import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  auditLog,
  chapter,
  course,
  lesson,
  mediaAsset,
  submission,
  submissionAttachment,
  submissionReview,
  user,
} from '@/config/db/schema';
import {
  assertFeedbackDoc,
  serializeDocToText,
} from '@/modules/assignments/policy';
import { hasActiveCourseAccess } from '@/modules/course-access/service';
import { getUuid } from '@/lib/hash';

import {
  assertAttachmentAssetIds,
  assertLearnerSubmissionReadAccess,
  assertReviewAllowedForCourse,
  assertReviewPayload,
  assertSubmissionAttachmentLimits,
  assertSubmissionContent,
  nextAttemptNumber,
} from './policy';

export type SubmissionAuditContext = {
  ip?: string | null;
  userAgent?: string | null;
};

type SubmissionServiceError = Error & { code: string };

function submissionError(
  code: string,
  message: string
): SubmissionServiceError {
  const error = new Error(message) as SubmissionServiceError;
  error.code = code;
  return error;
}

type AssignmentContext = {
  assignmentId: string;
  assignmentName: string;
  assignmentContentHtml: string;
  assignmentContentText: string;
  lessonId: string;
  lessonTitle: string;
  courseId: string;
  accessPolicy: string;
  isPublished: boolean;
  publishedVersionId: string | null;
  availableFrom: Date | null;
  dueAt: Date | null;
  maxAttempts: number | null;
};

async function getAssignmentContext(query: any, assignmentId: string) {
  const contexts = await query
    .select({
      assignmentId: assignment.id,
      assignmentName: assignment.name,
      assignmentContentHtml: assignment.contentHtml,
      assignmentContentText: assignment.contentText,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      courseId: course.id,
      accessPolicy: course.accessPolicy,
      isPublished: course.isPublished,
      publishedVersionId: assignment.publishedVersionId,
      availableFrom: assignment.availableFrom,
      dueAt: assignment.dueAt,
      maxAttempts: assignment.maxAttempts,
    })
    .from(assignment)
    .innerJoin(lesson, eq(lesson.assignmentId, assignment.id))
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .innerJoin(course, eq(course.id, chapter.courseId))
    .where(
      and(
        eq(assignment.id, assignmentId),
        isNull(assignment.deletedAt),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt),
        isNull(course.deletedAt)
      )
    )
    .limit(2);

  if (contexts.length === 0) {
    throw submissionError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  }
  if (contexts.length > 1) {
    throw submissionError(
      'ASSIGNMENT_COURSE_CONFLICT',
      '作业存在多个课程归属，无法安全授权'
    );
  }
  return contexts[0] as AssignmentContext;
}

function assertPublishedAssignmentCourse(context: AssignmentContext) {
  if (!context.isPublished) {
    throw submissionError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  if (
    context.accessPolicy !== 'free' &&
    context.accessPolicy !== 'restricted'
  ) {
    throw submissionError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
  }
}

function learnerAssignmentSummary(
  context: AssignmentContext,
  accessState: 'available' | 'historical'
) {
  return {
    courseId: context.courseId,
    lessonId: context.lessonId,
    lessonTitle: context.lessonTitle,
    accessState,
    assignment: {
      id: context.assignmentId,
      name: context.assignmentName,
      contentHtml: context.assignmentContentHtml,
      contentText: context.assignmentContentText,
    },
  };
}

export async function getLearnerAssignmentSummary(input: {
  assignmentId: string;
  userId: string;
}) {
  return db().transaction(async (tx: any) => {
    const context = await getAssignmentContext(tx, input.assignmentId);
    assertPublishedAssignmentCourse(context);
    const hasActiveAccess =
      context.accessPolicy === 'free' ||
      (await hasActiveCourseAccess(
        input.userId,
        context.courseId,
        new Date(),
        tx
      ));
    if (!hasActiveAccess) {
      const [ownSubmission] = await tx
        .select({ id: submission.id })
        .from(submission)
        .where(
          and(
            eq(submission.assignmentId, input.assignmentId),
            eq(submission.userId, input.userId)
          )
        )
        .limit(1);
      if (!ownSubmission) {
        throw submissionError(
          'COURSE_ACCESS_REQUIRED',
          '受限课程需要有效课程访问资格'
        );
      }
    }
    return learnerAssignmentSummary(
      context,
      hasActiveAccess ? 'available' : 'historical'
    );
  });
}

export async function listLearnerCourseAssignments(input: {
  courseId: string;
  userId: string;
}) {
  return db().transaction(async (tx: any) => {
    const [targetCourse] = await tx
      .select({
        id: course.id,
        accessPolicy: course.accessPolicy,
        isPublished: course.isPublished,
      })
      .from(course)
      .where(and(eq(course.id, input.courseId), isNull(course.deletedAt)))
      .limit(1);
    if (!targetCourse) {
      throw submissionError('NOT_FOUND', '课程不存在');
    }
    if (!targetCourse.isPublished) {
      throw submissionError('COURSE_NOT_PUBLISHED', '课程尚未发布');
    }
    if (
      targetCourse.accessPolicy !== 'free' &&
      targetCourse.accessPolicy !== 'restricted'
    ) {
      throw submissionError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
    }

    const hasActiveAccess =
      targetCourse.accessPolicy === 'free' ||
      (await hasActiveCourseAccess(
        input.userId,
        input.courseId,
        new Date(),
        tx
      ));
    const rows = (await tx
      .select({
        assignmentId: assignment.id,
        assignmentName: assignment.name,
        assignmentContentHtml: assignment.contentHtml,
        assignmentContentText: assignment.contentText,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        courseId: course.id,
        accessPolicy: course.accessPolicy,
        isPublished: course.isPublished,
      })
      .from(assignment)
      .innerJoin(lesson, eq(lesson.assignmentId, assignment.id))
      .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
      .innerJoin(course, eq(course.id, chapter.courseId))
      .where(
        and(
          eq(course.id, input.courseId),
          isNull(assignment.deletedAt),
          isNull(lesson.deletedAt),
          isNull(chapter.deletedAt),
          isNull(course.deletedAt)
        )
      )
      .orderBy(
        asc(chapter.sortOrder),
        asc(lesson.sortOrder),
        asc(lesson.id)
      )) as AssignmentContext[];

    let visibleRows = rows;
    if (!hasActiveAccess) {
      const courseAssignmentIds = rows.map((item) => item.assignmentId);
      const submitted = courseAssignmentIds.length
        ? await tx
            .select({ assignmentId: submission.assignmentId })
            .from(submission)
            .where(
              and(
                eq(submission.userId, input.userId),
                inArray(submission.assignmentId, courseAssignmentIds)
              )
            )
        : [];
      const submittedIds = new Set(
        submitted.map((item: { assignmentId: string }) => item.assignmentId)
      );
      visibleRows = rows.filter((item) => submittedIds.has(item.assignmentId));
    }

    return {
      accessState: hasActiveAccess ? 'available' : 'historical',
      items: visibleRows.map((item) =>
        learnerAssignmentSummary(
          item,
          hasActiveAccess ? 'available' : 'historical'
        )
      ),
    };
  });
}

type SubmissionContext = AssignmentContext & {
  submissionId: string;
  userId: string;
};

async function getSubmissionContext(query: any, submissionId: string) {
  const contexts = await query
    .select({
      submissionId: submission.id,
      userId: submission.userId,
      assignmentId: assignment.id,
      courseId: course.id,
      accessPolicy: course.accessPolicy,
      isPublished: course.isPublished,
    })
    .from(submission)
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .innerJoin(lesson, eq(lesson.assignmentId, assignment.id))
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .innerJoin(course, eq(course.id, chapter.courseId))
    .where(
      and(
        eq(submission.id, submissionId),
        isNull(assignment.deletedAt),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt),
        isNull(course.deletedAt)
      )
    )
    .limit(2);

  if (contexts.length === 0) {
    throw submissionError('SUBMISSION_NOT_FOUND', '提交不存在');
  }
  if (contexts.length > 1) {
    throw submissionError(
      'ASSIGNMENT_COURSE_CONFLICT',
      '提交关联作业存在多个课程归属'
    );
  }
  return contexts[0] as SubmissionContext;
}

export async function getAssignmentCourseId(assignmentId: string) {
  return db().transaction(async (tx: any) => {
    const context = await getAssignmentContext(tx, assignmentId);
    return context.courseId;
  });
}

export async function getSubmissionCourseId(submissionId: string) {
  return db().transaction(async (tx: any) => {
    const context = await getSubmissionContext(tx, submissionId);
    return context.courseId;
  });
}

async function loadAttachments(query: any, submissionIds: string[]) {
  const result = new Map<string, any[]>();
  if (!submissionIds.length) return result;

  const rows = await query
    .select()
    .from(submissionAttachment)
    .where(inArray(submissionAttachment.submissionId, submissionIds))
    .orderBy(asc(submissionAttachment.createdAt), asc(submissionAttachment.id));
  for (const row of rows) {
    const list = result.get(row.submissionId) || [];
    list.push(row);
    result.set(row.submissionId, list);
  }
  return result;
}

async function loadLatestReviews(query: any, submissionIds: string[]) {
  const result = new Map<string, any>();
  if (!submissionIds.length) return result;

  const rows = await query
    .select()
    .from(submissionReview)
    .where(
      and(
        inArray(submissionReview.submissionId, submissionIds),
        isNull(submissionReview.invalidatedAt)
      )
    )
    .orderBy(desc(submissionReview.createdAt), desc(submissionReview.id));
  for (const row of rows) {
    if (!result.has(row.submissionId)) result.set(row.submissionId, row);
  }
  return result;
}

async function hydrateSubmissions(query: any, rows: any[]) {
  const ids = rows.map((row) => row.id);
  const attachments = await loadAttachments(query, ids);
  const latestReviews = await loadLatestReviews(query, ids);
  return rows.map((row) => ({
    ...row,
    attachments: attachments.get(row.id) || [],
    latestReview: latestReviews.get(row.id) || null,
  }));
}

function isUniqueConflict(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  return (
    typed?.code === '23505' ||
    (typeof typed?.message === 'string' &&
      /unique|duplicate/i.test(typed.message))
  );
}

function isAttachmentUniqueConflict(error: unknown) {
  const typed = error as { constraint?: unknown; message?: unknown } | null;
  return (
    typed?.constraint === 'uq_submission_attachment_asset' ||
    (typeof typed?.message === 'string' &&
      /uq_submission_attachment_asset|submission_attachment\.asset_id/.test(
        typed.message
      ))
  );
}

export async function createSubmission(input: {
  assignmentId: string;
  userId: string;
  contentHtml: unknown;
  attachmentAssetIds?: unknown;
  expectedAssignmentVersionId?: unknown;
  auditContext?: SubmissionAuditContext;
}) {
  const contentHtml = assertSubmissionContent(input.contentHtml);
  const attachmentAssetIds = assertAttachmentAssetIds(input.attachmentAssetIds);

  try {
    return await db().transaction(async (tx: any) => {
      const context = await getAssignmentContext(tx, input.assignmentId);
      if (!context.isPublished) {
        throw submissionError('COURSE_NOT_PUBLISHED', '课程尚未发布');
      }
      if (context.accessPolicy === 'restricted') {
        const hasAccess = await hasActiveCourseAccess(
          input.userId,
          context.courseId,
          new Date(),
          tx
        );
        if (!hasAccess) {
          throw submissionError(
            'COURSE_ACCESS_REQUIRED',
            '受限课程需要有效课程访问资格'
          );
        }
      }
      if (
        context.accessPolicy !== 'free' &&
        context.accessPolicy !== 'restricted'
      ) {
        throw submissionError(
          'COURSE_ACCESS_POLICY_INVALID',
          '课程访问策略无效'
        );
      }

      // Expand-and-contract: every assignment carries a published version
      // after the teacher-workflow migration; clients that have not
      // adopted versions yet simply omit expectedAssignmentVersionId.
      if (!context.publishedVersionId) {
        throw submissionError('ASSIGNMENT_NOT_AVAILABLE', '作业当前不可提交');
      }
      if (
        input.expectedAssignmentVersionId !== undefined &&
        input.expectedAssignmentVersionId !== context.publishedVersionId
      ) {
        throw submissionError(
          'ASSIGNMENT_VERSION_CHANGED',
          '作业版本已更新，请刷新后重新提交'
        );
      }
      if (context.availableFrom && new Date() < context.availableFrom) {
        throw submissionError('ASSIGNMENT_NOT_AVAILABLE', '作业尚未开放提交');
      }

      const previous = await tx
        .select({ attemptNo: submission.attemptNo })
        .from(submission)
        .where(
          and(
            eq(submission.assignmentId, input.assignmentId),
            eq(submission.userId, input.userId)
          )
        )
        .orderBy(desc(submission.attemptNo));
      const attemptNo = nextAttemptNumber(
        previous.map((row: { attemptNo: number }) => row.attemptNo)
      );
      // Spec §6: attempts are only consumed by successful creations.
      if (context.maxAttempts !== null && attemptNo > context.maxAttempts) {
        throw submissionError(
          'SUBMISSION_ATTEMPT_LIMIT',
          '已达到该作业的最大提交次数'
        );
      }

      const submittedAt = new Date();
      const uniqueAttachmentAssetIds = [...new Set(attachmentAssetIds)];
      const assets = uniqueAttachmentAssetIds.length
        ? await tx
            .select()
            .from(mediaAsset)
            .where(
              and(
                inArray(mediaAsset.id, uniqueAttachmentAssetIds),
                isNull(mediaAsset.deletedAt)
              )
            )
        : [];
      if (assets.length !== uniqueAttachmentAssetIds.length) {
        throw submissionError(
          'SUBMISSION_ATTACHMENT_INVALID',
          '提交附件不存在或已删除'
        );
      }
      for (const asset of assets) {
        if (
          asset.kind !== 'attachment' ||
          asset.bucketClass !== 'private-business' ||
          asset.status !== 'ready' ||
          asset.ownerUserId !== input.userId ||
          !(asset.pendingExpiresAt instanceof Date) ||
          asset.pendingExpiresAt <= submittedAt ||
          !asset.sourceKey.startsWith(`attachments/${input.userId}/`)
        ) {
          throw submissionError(
            'SUBMISSION_ATTACHMENT_INVALID',
            '提交附件不是当前用户可用的已处理附件'
          );
        }
      }
      assertSubmissionAttachmentLimits(attachmentAssetIds, assets);

      const submissionId = getUuid();
      await tx.insert(submission).values({
        id: submissionId,
        assignmentId: input.assignmentId,
        userId: input.userId,
        attemptNo,
        contentHtml,
        assignmentVersionId: context.publishedVersionId,
        // Spec §6: late submissions are allowed and flagged immutably.
        isLate: Boolean(context.dueAt && submittedAt > context.dueAt),
        submittedAt,
      });

      if (assets.length) {
        await tx.insert(submissionAttachment).values(
          assets.map((asset: any) => ({
            id: getUuid(),
            submissionId,
            assetId: asset.id,
            originalName: asset.title || asset.id,
            sizeBytes: asset.sizeBytes ?? 0,
            createdAt: submittedAt,
          }))
        );
        await tx
          .update(mediaAsset)
          .set({ pendingExpiresAt: null, updatedAt: submittedAt })
          .where(inArray(mediaAsset.id, uniqueAttachmentAssetIds));
      }

      await tx.insert(auditLog).values({
        id: getUuid(),
        actorId: input.userId,
        action: 'submission.create',
        resourceType: 'submission',
        resourceId: submissionId,
        beforeJson: null,
        afterJson: JSON.stringify({
          assignmentId: input.assignmentId,
          userId: input.userId,
          attemptNo,
          attachmentAssetIds,
        }),
        ip: input.auditContext?.ip || null,
        userAgent: input.auditContext?.userAgent || null,
      });

      const [created] = await tx
        .select()
        .from(submission)
        .where(eq(submission.id, submissionId))
        .limit(1);
      if (!created) {
        throw submissionError('SUBMISSION_CREATE_FAILED', '提交创建失败');
      }
      return (await hydrateSubmissions(tx, [created]))[0];
    });
  } catch (error) {
    if (isAttachmentUniqueConflict(error)) {
      throw submissionError(
        'SUBMISSION_ATTACHMENT_INVALID',
        '提交附件已绑定到其他提交'
      );
    }
    if (isUniqueConflict(error)) {
      throw submissionError(
        'SUBMISSION_STATE_CONFLICT',
        '提交次数已被其他请求占用，请重新读取后重试'
      );
    }
    throw error;
  }
}

export async function listSubmissionsForLearner(input: {
  assignmentId: string;
  userId: string;
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const context = await getAssignmentContext(tx, input.assignmentId);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(submission)
      .where(
        and(
          eq(submission.assignmentId, input.assignmentId),
          eq(submission.userId, input.userId)
        )
      );
    const total = Number(totalResult?.count || 0);
    const hasActiveAccess =
      context.accessPolicy === 'restricted'
        ? await hasActiveCourseAccess(
            input.userId,
            context.courseId,
            new Date(),
            tx
          )
        : true;
    assertLearnerSubmissionReadAccess(
      context.accessPolicy,
      hasActiveAccess,
      total > 0
    );
    const rows = await tx
      .select()
      .from(submission)
      .where(
        and(
          eq(submission.assignmentId, input.assignmentId),
          eq(submission.userId, input.userId)
        )
      )
      .orderBy(desc(submission.submittedAt), desc(submission.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return {
      items: await hydrateSubmissions(tx, rows),
      total,
    };
  });
}

export async function listSubmissionsForAdmin(input: {
  assignmentId: string;
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    await getAssignmentContext(tx, input.assignmentId);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(submission)
      .where(eq(submission.assignmentId, input.assignmentId));
    const rows = await tx
      .select({
        id: submission.id,
        assignmentId: submission.assignmentId,
        userId: submission.userId,
        attemptNo: submission.attemptNo,
        contentHtml: submission.contentHtml,
        submittedAt: submission.submittedAt,
        userName: user.name,
        userEmail: user.email,
      })
      .from(submission)
      .innerJoin(user, eq(user.id, submission.userId))
      .where(eq(submission.assignmentId, input.assignmentId))
      .orderBy(desc(submission.submittedAt), desc(submission.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return {
      items: await hydrateSubmissions(tx, rows),
      total: Number(totalResult?.count || 0),
    };
  });
}

export async function listSubmissionReviews(input: {
  submissionId: string;
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    await getSubmissionContext(tx, input.submissionId);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(submissionReview)
      .where(eq(submissionReview.submissionId, input.submissionId));
    const items = await tx
      .select({
        id: submissionReview.id,
        submissionId: submissionReview.submissionId,
        reviewerId: submissionReview.reviewerId,
        reviewerName: user.name,
        grade: submissionReview.grade,
        feedback: submissionReview.feedback,
        feedbackDoc: submissionReview.feedbackDoc,
        createdAt: submissionReview.createdAt,
        invalidatedAt: submissionReview.invalidatedAt,
        invalidatedBy: submissionReview.invalidatedBy,
        invalidationReason: submissionReview.invalidationReason,
      })
      .from(submissionReview)
      .innerJoin(user, eq(user.id, submissionReview.reviewerId))
      .where(eq(submissionReview.submissionId, input.submissionId))
      .orderBy(desc(submissionReview.createdAt), desc(submissionReview.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export async function listSubmissionReviewsForLearner(input: {
  submissionId: string;
  userId: string;
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const [ownedSubmission] = await tx
      .select({ id: submission.id })
      .from(submission)
      .where(
        and(
          eq(submission.id, input.submissionId),
          eq(submission.userId, input.userId)
        )
      )
      .limit(1);
    if (!ownedSubmission) {
      throw submissionError('SUBMISSION_NOT_FOUND', '提交不存在');
    }

    const context = await getSubmissionContext(tx, input.submissionId);
    const hasActiveAccess =
      context.accessPolicy === 'restricted'
        ? await hasActiveCourseAccess(
            input.userId,
            context.courseId,
            new Date(),
            tx
          )
        : true;
    assertLearnerSubmissionReadAccess(
      context.accessPolicy,
      hasActiveAccess,
      true
    );

    // Spec §7: invalidated reviews are hidden from learners entirely.
    const activeReviewFilter = and(
      eq(submissionReview.submissionId, input.submissionId),
      isNull(submissionReview.invalidatedAt)
    );
    const [totalResult] = await tx
      .select({ count: count() })
      .from(submissionReview)
      .where(activeReviewFilter);
    const items = await tx
      .select({
        id: submissionReview.id,
        submissionId: submissionReview.submissionId,
        reviewerId: submissionReview.reviewerId,
        reviewerName: user.name,
        grade: submissionReview.grade,
        feedback: submissionReview.feedback,
        createdAt: submissionReview.createdAt,
        invalidatedAt: submissionReview.invalidatedAt,
      })
      .from(submissionReview)
      .innerJoin(user, eq(user.id, submissionReview.reviewerId))
      .where(activeReviewFilter)
      .orderBy(desc(submissionReview.createdAt), desc(submissionReview.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export async function createSubmissionReview(input: {
  submissionId: string;
  reviewerId: string;
  grade?: unknown;
  feedback?: unknown;
  feedbackDoc?: unknown;
  auditContext?: SubmissionAuditContext;
}) {
  // Rich feedback (Tiptap JSON) is the source of truth when provided;
  // the legacy plain-text feedback column is mirrored from it.
  const feedbackDoc =
    input.feedbackDoc === undefined || input.feedbackDoc === null
      ? null
      : assertFeedbackDoc(input.feedbackDoc);
  const payload = assertReviewPayload({
    grade: input.grade,
    feedback: feedbackDoc ? serializeDocToText(feedbackDoc) : input.feedback,
  });

  return db().transaction(async (tx: any) => {
    const context = await getSubmissionContext(tx, input.submissionId);
    assertReviewAllowedForCourse(context.accessPolicy);

    const reviewId = getUuid();
    const createdAt = new Date();
    await tx.insert(submissionReview).values({
      id: reviewId,
      submissionId: input.submissionId,
      reviewerId: input.reviewerId,
      grade: payload.grade,
      feedback: payload.feedback,
      feedbackDoc,
      createdAt,
      invalidatedAt: null,
    });

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.reviewerId,
      action: 'submission.review',
      resourceType: 'submission',
      resourceId: input.submissionId,
      beforeJson: null,
      afterJson: JSON.stringify({
        reviewId,
        grade: payload.grade,
        feedbackLength: payload.feedback.length,
        hasFeedbackDoc: Boolean(feedbackDoc),
      }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });

    const [created] = await tx
      .select()
      .from(submissionReview)
      .where(eq(submissionReview.id, reviewId))
      .limit(1);
    if (!created) {
      throw submissionError('SUBMISSION_REVIEW_CREATE_FAILED', '批改创建失败');
    }
    return created;
  });
}
