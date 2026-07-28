import { eq, inArray } from 'drizzle-orm';

import { ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  assignment,
  auditLog,
  chapter,
  course,
  courseAccessGrant,
  courseOrder,
  courseTeacher,
  lesson,
  lessonProgress,
  siteContentDocument,
  siteContentVersion,
  submission,
  submissionReview,
  systemAlert,
  user,
} from '@/config/db/schema';
import {
  getAllConfigs,
  isEmailVerificationEnabled,
} from '@/modules/config/service';
import { publishCourse } from '@/modules/courses/content-service';
import { getUserRoles } from '@/modules/rbac/service';
import { defaultSiteContent } from '@/modules/site-content/policy';

const DAY_MS = 24 * 60 * 60 * 1000;

export const INTEGRATION_FIXTURE_IDS = {
  freeCourseId: '00000000-0000-4000-8000-000000000101',
  restrictedCourseId: '00000000-0000-4000-8000-000000000102',
  freeChapterId: '00000000-0000-4000-8000-000000000111',
  restrictedChapterId: '00000000-0000-4000-8000-000000000112',
  freeLessonId: '00000000-0000-4000-8000-000000000121',
  restrictedLessonId: '00000000-0000-4000-8000-000000000122',
  assignmentId: '00000000-0000-4000-8000-000000000131',
  validGrantId: '00000000-0000-4000-8000-000000000201',
  expiredGrantId: '00000000-0000-4000-8000-000000000202',
  revokedGrantId: '00000000-0000-4000-8000-000000000203',
  pendingOrderId: '00000000-0000-4000-8000-000000000301',
  paidOrderId: '00000000-0000-4000-8000-000000000302',
  cancelledOrderId: '00000000-0000-4000-8000-000000000303',
  refundedOrderId: '00000000-0000-4000-8000-000000000304',
  paidOrderGrantId: '00000000-0000-4000-8000-000000000305',
  refundedOrderGrantId: '00000000-0000-4000-8000-000000000306',
  submissionId: '00000000-0000-4000-8000-000000000401',
  reviewId: '00000000-0000-4000-8000-000000000402',
  siteConfigDocumentId: '00000000-0000-4000-8000-000000000501',
  homeContentDocumentId: '00000000-0000-4000-8000-000000000502',
  siteConfigVersionId: '00000000-0000-4000-8000-000000000511',
  homeContentVersionId: '00000000-0000-4000-8000-000000000512',
  openAlertId: '00000000-0000-4000-8000-000000000601',
  resolvedAlertId: '00000000-0000-4000-8000-000000000602',
  seedAuditId: '00000000-0000-4000-8000-000000000701',
} as const;

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + ' is required');
  return value;
}

function assertLocalWriteGuard() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('integration seed is forbidden in production');
  }
  if (process.env.INTEGRATION_SEED_ALLOW !== 'true') {
    throw new Error(
      'set INTEGRATION_SEED_ALLOW=true to enable local fixture writes'
    );
  }
  if (!['postgres', 'postgresql'].includes(envConfigs.database_provider)) {
    throw new Error('integration seed requires DATABASE_PROVIDER=postgres');
  }
  if (!envConfigs.database_url) throw new Error('DATABASE_URL is required');

  const host = new URL(envConfigs.database_url).hostname;
  const localHosts = new Set([
    'localhost',
    '127.0.0.1',
    '::1',
    '[::1]',
    'postgres',
  ]);
  if (
    !localHosts.has(host) &&
    process.env.INTEGRATION_ALLOW_REMOTE_DATABASE !== 'true'
  ) {
    throw new Error(
      'refusing non-local DATABASE_URL; set INTEGRATION_ALLOW_REMOTE_DATABASE=true only for an intentional rehearsal'
    );
  }
}

type IntegrationUsers = {
  adminId: string;
  teacherId: string;
  learnerId: string;
  unverifiedId: string;
};

type IntegrationUserRow = {
  id: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
};

type IntegrationRoleRow = { roleName: string };

async function assertExistingUsers(): Promise<IntegrationUsers> {
  const requireEmailVerification = isEmailVerificationEnabled(
    await getAllConfigs()
  );
  const ids = {
    adminId: requiredEnv('INTEGRATION_ADMIN_USER_ID'),
    teacherId: requiredEnv('INTEGRATION_TEACHER_USER_ID'),
    learnerId: requiredEnv('INTEGRATION_LEARNER_USER_ID'),
    unverifiedId: requiredEnv('INTEGRATION_UNVERIFIED_USER_ID'),
  };
  if (new Set(Object.values(ids)).size !== Object.values(ids).length) {
    throw new Error('integration user IDs must be distinct');
  }

  const rows = (await db()
    .select({
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      isActive: user.isActive,
    })
    .from(user)
    .where(inArray(user.id, Object.values(ids)))) as IntegrationUserRow[];
  const byId = new Map(rows.map((row) => [row.id, row]));

  for (const [label, id] of Object.entries(ids)) {
    const row = byId.get(id);
    if (!row) throw new Error(label + ' does not exist: ' + id);
    if (!row.isActive) throw new Error(label + ' must be active: ' + row.email);
  }

  if (requireEmailVerification) {
    if (byId.get(ids.adminId)?.emailVerified !== true) {
      throw new Error('admin user must have a verified email');
    }
    if (byId.get(ids.teacherId)?.emailVerified !== true) {
      throw new Error('teacher user must have a verified email');
    }
    if (byId.get(ids.learnerId)?.emailVerified !== true) {
      throw new Error('learner user must have a verified email');
    }
  }
  if (byId.get(ids.unverifiedId)?.emailVerified !== false) {
    throw new Error('unverified user must remain unverified');
  }

  const [adminRoles, teacherRoles] = (await Promise.all([
    getUserRoles(ids.adminId),
    getUserRoles(ids.teacherId),
  ])) as [IntegrationRoleRow[], IntegrationRoleRow[]];
  if (!adminRoles.some((item) => item.roleName === ROLES.ADMIN)) {
    throw new Error('admin user must have the admin role');
  }
  if (!teacherRoles.some((item) => item.roleName === ROLES.TEACHER)) {
    throw new Error('teacher user must have the teacher role');
  }

  return ids;
}

async function seedBusinessRows(ids: IntegrationUsers, now: Date) {
  const past = new Date(now.getTime() - 60 * DAY_MS);
  const recentPast = new Date(now.getTime() - 2 * DAY_MS);
  const future = new Date(now.getTime() + 30 * DAY_MS);
  const longFuture = new Date(now.getTime() + 60 * DAY_MS);

  await db().transaction(async (tx: any) => {
    await tx
      .insert(course)
      .values({
        id: INTEGRATION_FIXTURE_IDS.freeCourseId,
        title: 'Integration Free Course',
        category: 'integration',
        excerpt: 'Local integration fixture',
        contentHtml: '<p>Free integration fixture</p>',
        accessPolicy: 'free',
        accessDays: null,
        isPublished: false,
        sortOrder: 9001,
        createdBy: ids.adminId,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: course.id,
        set: {
          title: 'Integration Free Course',
          category: 'integration',
          excerpt: 'Local integration fixture',
          contentHtml: '<p>Free integration fixture</p>',
          accessPolicy: 'free',
          accessDays: null,
          isPublished: false,
          sortOrder: 9001,
          createdBy: ids.adminId,
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(course)
      .values({
        id: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
        title: 'Integration Restricted Course',
        category: 'integration',
        excerpt: 'Local restricted integration fixture',
        contentHtml: '<p>Restricted integration fixture</p>',
        accessPolicy: 'restricted',
        accessDays: 30,
        isPublished: false,
        sortOrder: 9002,
        createdBy: ids.adminId,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: course.id,
        set: {
          title: 'Integration Restricted Course',
          category: 'integration',
          excerpt: 'Local restricted integration fixture',
          contentHtml: '<p>Restricted integration fixture</p>',
          accessPolicy: 'restricted',
          accessDays: 30,
          isPublished: false,
          sortOrder: 9002,
          createdBy: ids.adminId,
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(assignment)
      .values({
        id: INTEGRATION_FIXTURE_IDS.assignmentId,
        name: 'Integration Assignment',
        contentHtml: '<p>Submit the integration fixture.</p>',
        contentText: 'Submit the integration fixture.',
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: assignment.id,
        set: {
          name: 'Integration Assignment',
          contentHtml: '<p>Submit the integration fixture.</p>',
          contentText: 'Submit the integration fixture.',
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(chapter)
      .values({
        id: INTEGRATION_FIXTURE_IDS.freeChapterId,
        courseId: INTEGRATION_FIXTURE_IDS.freeCourseId,
        title: 'Free Chapter',
        sortOrder: 0,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: chapter.id,
        set: {
          courseId: INTEGRATION_FIXTURE_IDS.freeCourseId,
          title: 'Free Chapter',
          sortOrder: 0,
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(chapter)
      .values({
        id: INTEGRATION_FIXTURE_IDS.restrictedChapterId,
        courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
        title: 'Restricted Chapter',
        sortOrder: 0,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: chapter.id,
        set: {
          courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
          title: 'Restricted Chapter',
          sortOrder: 0,
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(lesson)
      .values({
        id: INTEGRATION_FIXTURE_IDS.freeLessonId,
        chapterId: INTEGRATION_FIXTURE_IDS.freeChapterId,
        title: 'Free Lesson',
        description: 'Free integration lesson',
        assignmentId: null,
        isRequired: true,
        sortOrder: 0,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: lesson.id,
        set: {
          chapterId: INTEGRATION_FIXTURE_IDS.freeChapterId,
          title: 'Free Lesson',
          description: 'Free integration lesson',
          assignmentId: null,
          isRequired: true,
          sortOrder: 0,
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(lesson)
      .values({
        id: INTEGRATION_FIXTURE_IDS.restrictedLessonId,
        chapterId: INTEGRATION_FIXTURE_IDS.restrictedChapterId,
        title: 'Restricted Lesson',
        description: 'Restricted integration lesson',
        assignmentId: INTEGRATION_FIXTURE_IDS.assignmentId,
        isRequired: true,
        sortOrder: 0,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: lesson.id,
        set: {
          chapterId: INTEGRATION_FIXTURE_IDS.restrictedChapterId,
          title: 'Restricted Lesson',
          description: 'Restricted integration lesson',
          assignmentId: INTEGRATION_FIXTURE_IDS.assignmentId,
          isRequired: true,
          sortOrder: 0,
          deletedAt: null,
          updatedAt: now,
        },
      });

    await tx
      .insert(courseTeacher)
      .values({
        id: '00000000-0000-4000-8000-000000000113',
        courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
        teacherUserId: ids.teacherId,
        assignedBy: ids.adminId,
      })
      .onConflictDoUpdate({
        target: courseTeacher.id,
        set: {
          courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
          teacherUserId: ids.teacherId,
          assignedBy: ids.adminId,
        },
      });

    for (const grant of [
      {
        id: INTEGRATION_FIXTURE_IDS.validGrantId,
        startsAt: recentPast,
        expiresAt: future,
        revokedAt: null,
        revokedBy: null,
        revokeReason: null,
        reason: 'integration valid grant',
      },
      {
        id: INTEGRATION_FIXTURE_IDS.expiredGrantId,
        startsAt: past,
        expiresAt: recentPast,
        revokedAt: null,
        revokedBy: null,
        revokeReason: null,
        reason: 'integration expired grant',
      },
      {
        id: INTEGRATION_FIXTURE_IDS.revokedGrantId,
        startsAt: past,
        expiresAt: longFuture,
        revokedAt: recentPast,
        revokedBy: ids.adminId,
        revokeReason: 'integration revoked grant',
        reason: 'integration revoked grant',
      },
    ]) {
      await tx
        .insert(courseAccessGrant)
        .values({
          id: grant.id,
          courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
          userId: ids.learnerId,
          sourceType: 'manual',
          sourceId: null,
          startsAt: grant.startsAt,
          expiresAt: grant.expiresAt,
          grantedBy: ids.adminId,
          reason: grant.reason,
          revokedAt: grant.revokedAt,
          revokedBy: grant.revokedBy,
          revokeReason: grant.revokeReason,
        })
        .onConflictDoUpdate({
          target: courseAccessGrant.id,
          set: {
            courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
            userId: ids.learnerId,
            sourceType: 'manual',
            sourceId: null,
            startsAt: grant.startsAt,
            expiresAt: grant.expiresAt,
            grantedBy: ids.adminId,
            reason: grant.reason,
            revokedAt: grant.revokedAt,
            revokedBy: grant.revokedBy,
            revokeReason: grant.revokeReason,
          },
        });
    }

    for (const order of [
      {
        id: INTEGRATION_FIXTURE_IDS.pendingOrderId,
        orderNo: 'INTEGRATION-PENDING',
        status: 'pending',
        confirmedBy: null,
        paidAt: null,
        cancelledAt: null,
        refundedBy: null,
        refundedAt: null,
        externalTradeNo: 'INTEGRATION-EXT-PENDING',
      },
      {
        id: INTEGRATION_FIXTURE_IDS.paidOrderId,
        orderNo: 'INTEGRATION-PAID',
        status: 'paid',
        confirmedBy: ids.adminId,
        paidAt: recentPast,
        cancelledAt: null,
        refundedBy: null,
        refundedAt: null,
        externalTradeNo: 'INTEGRATION-EXT-PAID',
      },
      {
        id: INTEGRATION_FIXTURE_IDS.cancelledOrderId,
        orderNo: 'INTEGRATION-CANCELLED',
        status: 'cancelled',
        confirmedBy: null,
        paidAt: null,
        cancelledAt: recentPast,
        refundedBy: null,
        refundedAt: null,
        externalTradeNo: 'INTEGRATION-EXT-CANCELLED',
      },
      {
        id: INTEGRATION_FIXTURE_IDS.refundedOrderId,
        orderNo: 'INTEGRATION-REFUNDED',
        status: 'refunded',
        confirmedBy: ids.adminId,
        paidAt: past,
        cancelledAt: null,
        refundedBy: ids.adminId,
        refundedAt: recentPast,
        externalTradeNo: 'INTEGRATION-EXT-REFUNDED',
      },
    ]) {
      await tx
        .insert(courseOrder)
        .values({
          id: order.id,
          orderNo: order.orderNo,
          userId: ids.learnerId,
          courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
          amountCents: 19900,
          status: order.status,
          paymentMethod: 'offline',
          externalTradeNo: order.externalTradeNo,
          accessDays: 30,
          createdBy: ids.adminId,
          confirmedBy: order.confirmedBy,
          paidAt: order.paidAt,
          cancelledAt: order.cancelledAt,
          refundedBy: order.refundedBy,
          refundedAt: order.refundedAt,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: courseOrder.id,
          set: {
            orderNo: order.orderNo,
            userId: ids.learnerId,
            courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
            amountCents: 19900,
            status: order.status,
            paymentMethod: 'offline',
            externalTradeNo: order.externalTradeNo,
            accessDays: 30,
            createdBy: ids.adminId,
            confirmedBy: order.confirmedBy,
            paidAt: order.paidAt,
            cancelledAt: order.cancelledAt,
            refundedBy: order.refundedBy,
            refundedAt: order.refundedAt,
            updatedAt: now,
          },
        });
    }

    for (const grant of [
      {
        id: INTEGRATION_FIXTURE_IDS.paidOrderGrantId,
        sourceId: INTEGRATION_FIXTURE_IDS.paidOrderId,
        expiresAt: future,
        revokedAt: null,
        revokedBy: null,
        revokeReason: null,
      },
      {
        id: INTEGRATION_FIXTURE_IDS.refundedOrderGrantId,
        sourceId: INTEGRATION_FIXTURE_IDS.refundedOrderId,
        expiresAt: future,
        revokedAt: recentPast,
        revokedBy: ids.adminId,
        revokeReason: 'integration refunded order',
      },
    ]) {
      await tx
        .insert(courseAccessGrant)
        .values({
          id: grant.id,
          courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
          userId: ids.learnerId,
          sourceType: 'order',
          sourceId: grant.sourceId,
          startsAt: recentPast,
          expiresAt: grant.expiresAt,
          grantedBy: ids.adminId,
          reason: 'integration order grant',
          revokedAt: grant.revokedAt,
          revokedBy: grant.revokedBy,
          revokeReason: grant.revokeReason,
        })
        .onConflictDoUpdate({
          target: courseAccessGrant.id,
          set: {
            courseId: INTEGRATION_FIXTURE_IDS.restrictedCourseId,
            userId: ids.learnerId,
            sourceType: 'order',
            sourceId: grant.sourceId,
            startsAt: recentPast,
            expiresAt: grant.expiresAt,
            grantedBy: ids.adminId,
            reason: 'integration order grant',
            revokedAt: grant.revokedAt,
            revokedBy: grant.revokedBy,
            revokeReason: grant.revokeReason,
          },
        });
    }

    await tx
      .insert(lessonProgress)
      .values({
        userId: ids.learnerId,
        lessonId: INTEGRATION_FIXTURE_IDS.restrictedLessonId,
        completed: true,
        completedAt: recentPast,
        lastActivityAt: recentPast,
      })
      .onConflictDoUpdate({
        target: [lessonProgress.userId, lessonProgress.lessonId],
        set: {
          completed: true,
          completedAt: recentPast,
          lastActivityAt: recentPast,
        },
      });

    await tx
      .insert(submission)
      .values({
        id: INTEGRATION_FIXTURE_IDS.submissionId,
        assignmentId: INTEGRATION_FIXTURE_IDS.assignmentId,
        userId: ids.learnerId,
        attemptNo: 1,
        contentHtml: '<p>Integration submission</p>',
        submittedAt: recentPast,
      })
      .onConflictDoUpdate({
        target: submission.id,
        set: {
          assignmentId: INTEGRATION_FIXTURE_IDS.assignmentId,
          userId: ids.learnerId,
          attemptNo: 1,
          contentHtml: '<p>Integration submission</p>',
          submittedAt: recentPast,
        },
      });

    await tx
      .insert(submissionReview)
      .values({
        id: INTEGRATION_FIXTURE_IDS.reviewId,
        submissionId: INTEGRATION_FIXTURE_IDS.submissionId,
        reviewerId: ids.teacherId,
        grade: 92,
        feedback: 'Integration review',
        createdAt: recentPast,
        invalidatedAt: null,
      })
      .onConflictDoUpdate({
        target: submissionReview.id,
        set: {
          submissionId: INTEGRATION_FIXTURE_IDS.submissionId,
          reviewerId: ids.teacherId,
          grade: 92,
          feedback: 'Integration review',
          createdAt: recentPast,
          invalidatedAt: null,
        },
      });

    for (const document of [
      {
        id: INTEGRATION_FIXTURE_IDS.siteConfigDocumentId,
        key: 'site-config',
        versionId: INTEGRATION_FIXTURE_IDS.siteConfigVersionId,
        draftJson: JSON.stringify(defaultSiteContent('site-config')),
      },
      {
        id: INTEGRATION_FIXTURE_IDS.homeContentDocumentId,
        key: 'home-content',
        versionId: INTEGRATION_FIXTURE_IDS.homeContentVersionId,
        draftJson: JSON.stringify(defaultSiteContent('home-content')),
      },
    ]) {
      await tx
        .insert(siteContentDocument)
        .values({
          id: document.id,
          key: document.key,
          draftJson: document.draftJson,
          schemaVersion: 1,
          version: 1,
          publishedVersion: 1,
          updatedBy: ids.adminId,
          publishedAt: recentPast,
        })
        .onConflictDoUpdate({
          target: siteContentDocument.id,
          set: {
            key: document.key,
            draftJson: document.draftJson,
            schemaVersion: 1,
            version: 1,
            publishedVersion: 1,
            updatedBy: ids.adminId,
            publishedAt: recentPast,
            updatedAt: now,
          },
        });

      await tx
        .insert(siteContentVersion)
        .values({
          id: document.versionId,
          documentId: document.id,
          version: 1,
          contentJson: document.draftJson,
          publishedBy: ids.adminId,
          publishedAt: recentPast,
          sourceVersionId: null,
        })
        .onConflictDoUpdate({
          target: siteContentVersion.id,
          set: {
            documentId: document.id,
            version: 1,
            contentJson: document.draftJson,
            publishedBy: ids.adminId,
            publishedAt: recentPast,
            sourceVersionId: null,
          },
        });
    }

    await tx
      .insert(systemAlert)
      .values({
        id: INTEGRATION_FIXTURE_IDS.openAlertId,
        type: 'capacity_threshold',
        severity: 'warning',
        status: 'open',
        message: 'Integration open capacity alert',
        detectedAt: recentPast,
        resolvedBy: null,
        resolvedAt: null,
      })
      .onConflictDoUpdate({
        target: systemAlert.id,
        set: {
          type: 'capacity_threshold',
          severity: 'warning',
          status: 'open',
          message: 'Integration open capacity alert',
          detectedAt: recentPast,
          resolvedBy: null,
          resolvedAt: null,
        },
      });

    await tx
      .insert(systemAlert)
      .values({
        id: INTEGRATION_FIXTURE_IDS.resolvedAlertId,
        type: 'worker_heartbeat',
        severity: 'info',
        status: 'resolved',
        message: 'Integration resolved worker alert',
        detectedAt: past,
        resolvedBy: ids.adminId,
        resolvedAt: recentPast,
      })
      .onConflictDoUpdate({
        target: systemAlert.id,
        set: {
          type: 'worker_heartbeat',
          severity: 'info',
          status: 'resolved',
          message: 'Integration resolved worker alert',
          detectedAt: past,
          resolvedBy: ids.adminId,
          resolvedAt: recentPast,
        },
      });

    await tx
      .insert(auditLog)
      .values({
        id: INTEGRATION_FIXTURE_IDS.seedAuditId,
        actorId: ids.adminId,
        action: 'integration.seed',
        resourceType: 'integration_fixture',
        resourceId: 'integration',
        beforeJson: null,
        afterJson: JSON.stringify({
          courseIds: [
            INTEGRATION_FIXTURE_IDS.freeCourseId,
            INTEGRATION_FIXTURE_IDS.restrictedCourseId,
          ],
          orderIds: [
            INTEGRATION_FIXTURE_IDS.pendingOrderId,
            INTEGRATION_FIXTURE_IDS.paidOrderId,
            INTEGRATION_FIXTURE_IDS.cancelledOrderId,
            INTEGRATION_FIXTURE_IDS.refundedOrderId,
          ],
        }),
        ip: null,
        userAgent: 'integration-seed',
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: auditLog.id,
        set: {
          actorId: ids.adminId,
          action: 'integration.seed',
          resourceType: 'integration_fixture',
          resourceId: 'integration',
          beforeJson: null,
          afterJson: JSON.stringify({
            courseIds: [
              INTEGRATION_FIXTURE_IDS.freeCourseId,
              INTEGRATION_FIXTURE_IDS.restrictedCourseId,
            ],
            orderIds: [
              INTEGRATION_FIXTURE_IDS.pendingOrderId,
              INTEGRATION_FIXTURE_IDS.paidOrderId,
              INTEGRATION_FIXTURE_IDS.cancelledOrderId,
              INTEGRATION_FIXTURE_IDS.refundedOrderId,
            ],
          }),
          ip: null,
          userAgent: 'integration-seed',
          createdAt: now,
        },
      });
  });
}

async function publishFixtureCourses(actorId: string) {
  for (const courseId of [
    INTEGRATION_FIXTURE_IDS.freeCourseId,
    INTEGRATION_FIXTURE_IDS.restrictedCourseId,
  ]) {
    const [row] = await db()
      .select({
        isPublished: course.isPublished,
        draftVersion: course.draftVersion,
      })
      .from(course)
      .where(eq(course.id, courseId))
      .limit(1);
    if (!row?.isPublished) {
      await publishCourse({
        courseId,
        expectedDraftVersion: row?.draftVersion ?? 0,
        actorId,
      });
    }
  }
}

async function main() {
  assertLocalWriteGuard();
  const users = await assertExistingUsers();
  const now = new Date();
  await seedBusinessRows(users, now);
  await publishFixtureCourses(users.adminId);
  console.log(
    JSON.stringify(
      {
        users,
        ...INTEGRATION_FIXTURE_IDS,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error('[integration-seed] ' + (error as Error).message);
  process.exitCode = 1;
});
