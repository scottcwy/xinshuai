import { and, asc, count, desc, eq, gt, inArray, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  assignmentVersion,
  assignmentVersionAttachment,
  auditLog,
  chapter,
  course,
  courseVersion,
  lesson,
  mediaAsset,
  mediaUploadSession,
  submission,
  submissionAttachment,
  submissionReview,
  user,
} from '@/config/db/schema';
import {
  assertFeedbackDoc,
  assertMediaReferences,
  ASSIGNMENT_DOC_SCHEMA_VERSION,
  extractAssetReferences,
  serializeDocToHtml,
  serializeDocToText,
} from '@/modules/assignments/policy';
import {
  getCourseElapsedDays,
  hasActiveCourseAccess,
  isCourseChapterUnlocked,
} from '@/modules/course-access/service';
import {
  loadPublishedAssignmentContext,
  loadPublishedCourseSnapshot,
} from '@/modules/courses/lifecycle-service';
import { isDatabaseUniqueConflict } from '@/lib/database-errors';
import { getUuid } from '@/lib/hash';

import {
  assertLearnerSubmissionReadAccess,
  assertReviewAllowedForCourse,
  assertReviewPayload,
  assertSubmissionContent,
  assertSubmissionContentDoc,
  assertSubmissionDocumentSchemaVersion,
  htmlToSubmissionDoc,
  nextAttemptNumber,
  SUBMISSION_DOC_SCHEMA_VERSION,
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
  assignmentContentDoc: unknown;
  assignmentAttachments: Array<{
    id: string;
    type: string;
    title: string | null;
    sortOrder: number;
  }>;
  lessonId: string;
  lessonTitle: string;
  courseId: string;
  accessPolicy: string;
  chapterUnlockDay: number;
  isPublished: boolean;
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  publishedVersionId: string | null;
  availableFrom: Date | null;
  dueAt: Date | null;
  maxAttempts: number | null;
};

async function loadAssignmentVersionAttachments(
  query: any,
  versionIds: string[]
) {
  const result = new Map<
    string,
    Array<{
      id: string;
      type: string;
      title: string | null;
      sortOrder: number;
    }>
  >();
  if (versionIds.length === 0) return result;
  const rows = await query
    .select({
      id: assignmentVersionAttachment.id,
      assignmentVersionId: assignmentVersionAttachment.assignmentVersionId,
      type: assignmentVersionAttachment.type,
      title: assignmentVersionAttachment.title,
      sortOrder: assignmentVersionAttachment.sortOrder,
    })
    .from(assignmentVersionAttachment)
    .innerJoin(
      mediaAsset,
      and(
        eq(mediaAsset.id, assignmentVersionAttachment.assetId),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt)
      )
    )
    .where(inArray(assignmentVersionAttachment.assignmentVersionId, versionIds))
    .orderBy(
      asc(assignmentVersionAttachment.sortOrder),
      asc(assignmentVersionAttachment.id)
    );
  for (const row of rows) {
    const current = result.get(row.assignmentVersionId) || [];
    current.push({
      id: row.id,
      type: row.type,
      title: row.title,
      sortOrder: row.sortOrder,
    });
    result.set(row.assignmentVersionId, current);
  }
  return result;
}

async function getAssignmentContexts(
  query: any,
  assignmentId: string,
  courseVersionId?: string
) {
  let loaded: Awaited<ReturnType<typeof loadPublishedAssignmentContext>>;
  try {
    loaded = await loadPublishedAssignmentContext(
      query,
      assignmentId,
      courseVersionId
    );
  } catch (error) {
    if ((error as { code?: string })?.code === 'NOT_FOUND') {
      throw submissionError('ASSIGNMENT_NOT_FOUND', '作业不存在');
    }
    throw error;
  }
  const [version] = await query
    .select()
    .from(assignmentVersion)
    .where(
      and(
        eq(assignmentVersion.id, loaded.assignments[0].assignmentVersionId),
        eq(assignmentVersion.assignmentId, assignmentId)
      )
    )
    .limit(1);
  if (!version) {
    throw submissionError('ASSIGNMENT_NOT_FOUND', '作业发布版本不存在');
  }
  const attachments = await loadAssignmentVersionAttachments(query, [
    loaded.assignments[0].assignmentVersionId,
  ]);
  return loaded.assignments.map(
    (binding) =>
      ({
        assignmentId,
        assignmentName: version.name,
        assignmentContentHtml: serializeDocToHtml(version.contentDoc),
        assignmentContentText: serializeDocToText(version.contentDoc),
        assignmentContentDoc: version.contentDoc,
        assignmentAttachments:
          attachments.get(binding.assignmentVersionId) || [],
        lessonId: binding.lessonId,
        lessonTitle: binding.lessonTitle,
        courseId: binding.courseId,
        accessPolicy: loaded.published.currentAccessPolicy,
        chapterUnlockDay: binding.chapterUnlockDay,
        isPublished: true,
        courseVersionId: binding.courseVersionId,
        isCurrentCourseVersion: loaded.published.isCurrentVersion,
        publishedVersionId: binding.assignmentVersionId,
        availableFrom: binding.availableFrom
          ? new Date(binding.availableFrom)
          : null,
        dueAt: binding.dueAt ? new Date(binding.dueAt) : null,
        maxAttempts: binding.maxAttempts,
      }) satisfies AssignmentContext
  );
}

async function getAssignmentContext(
  query: any,
  assignmentId: string,
  courseVersionId?: string,
  lessonId?: string
) {
  const contexts = await getAssignmentContexts(
    query,
    assignmentId,
    courseVersionId
  );
  const context = lessonId
    ? contexts.find((item) => item.lessonId === lessonId)
    : contexts[0];
  if (!context) {
    throw submissionError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  }
  return context;
}

async function resolveLearnerAssignmentContext(
  query: any,
  input: {
    assignmentId: string;
    userId: string;
    courseVersionId?: string;
    lessonId?: string;
  }
) {
  const contexts = await getAssignmentContexts(
    query,
    input.assignmentId,
    input.courseVersionId
  );
  const requested = input.lessonId
    ? contexts.find((item) => item.lessonId === input.lessonId)
    : undefined;
  if (input.lessonId && !requested) {
    throw submissionError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  }
  const first = requested ?? contexts[0];
  assertPublishedAssignmentCourse(first);
  const hasActiveAccess =
    first.accessPolicy === 'free' ||
    (await hasActiveCourseAccess(
      input.userId,
      first.courseId,
      new Date(),
      query
    ));
  if (!hasActiveAccess || first.accessPolicy === 'free') {
    return { context: first, hasActiveAccess };
  }
  const elapsedDays = await getCourseElapsedDays(
    query,
    input.userId,
    first.courseId,
    new Date()
  );
  const context = requested
    ? isCourseChapterUnlocked(requested.chapterUnlockDay, elapsedDays)
      ? requested
      : undefined
    : contexts.find((item) =>
        isCourseChapterUnlocked(item.chapterUnlockDay, elapsedDays)
      );
  if (!context) {
    throw submissionError('LESSON_LOCKED', '章节尚未解锁');
  }
  return { context, hasActiveAccess };
}

async function assertAssignmentLessonUnlocked(
  tx: any,
  userId: string,
  context: AssignmentContext,
  hasActiveAccess: boolean,
  now = new Date()
) {
  if (context.accessPolicy !== 'restricted' || !hasActiveAccess) return;
  const elapsedDays = await getCourseElapsedDays(
    tx,
    userId,
    context.courseId,
    now
  );
  if (!isCourseChapterUnlocked(context.chapterUnlockDay, elapsedDays)) {
    throw submissionError('LESSON_LOCKED', '章节尚未解锁');
  }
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
    courseVersionId: context.courseVersionId,
    isCurrentCourseVersion: context.isCurrentCourseVersion,
    assignment: {
      id: context.assignmentId,
      name: context.assignmentName,
      contentHtml: context.assignmentContentHtml,
      contentText: context.assignmentContentText,
      contentDoc: context.assignmentContentDoc,
      versionId: context.publishedVersionId,
      attachments: context.assignmentAttachments,
      // assignment-media-lifecycle-fix-v1 §4.3：开放/截止/最大提交次数对学员可见。
      availableFrom: context.availableFrom
        ? context.availableFrom.toISOString()
        : null,
      dueAt: context.dueAt ? context.dueAt.toISOString() : null,
      maxAttempts: context.maxAttempts,
    },
  };
}

/**
 * Frozen spec §12/§17: learners may upload assignment media only for a
 * published assignment they can currently access (or have history for) and
 * only after the availability window opens. The route layer calls this before
 * any upload authorization; the upload service re-checks the assignment row.
 */
export async function assertLearnerAssignmentMediaScope(input: {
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
    if (context.availableFrom && new Date() < context.availableFrom) {
      throw submissionError('ASSIGNMENT_NOT_AVAILABLE', '作业尚未开放提交');
    }
    return {
      assignmentId: input.assignmentId,
      courseId: context.courseId,
      versionId: context.publishedVersionId,
    };
  });
}

export async function getLearnerAssignmentSummary(input: {
  assignmentId: string;
  userId: string;
  courseVersionId?: string;
  lessonId?: string;
}) {
  return db().transaction(async (tx: any) => {
    const { context, hasActiveAccess } = await resolveLearnerAssignmentContext(
      tx,
      input
    );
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
  courseVersionId?: string;
}) {
  return db().transaction(async (tx: any) => {
    const published = await loadPublishedCourseSnapshot(
      tx,
      input.courseId,
      input.courseVersionId
    );
    const targetCourse = published.snapshot;
    const accessPolicy = published.currentAccessPolicy;
    if (accessPolicy !== 'free' && accessPolicy !== 'restricted') {
      throw submissionError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
    }

    const hasActiveAccess =
      accessPolicy === 'free' ||
      (await hasActiveCourseAccess(
        input.userId,
        input.courseId,
        new Date(),
        tx
      ));
    const publishedBindings = targetCourse.chapters.flatMap(
      (publishedChapter) =>
        publishedChapter.lessons.flatMap((publishedLesson) =>
          publishedLesson.assignments.map((binding) => ({
            binding,
            lessonId: publishedLesson.id,
            lessonTitle: publishedLesson.title,
            chapterUnlockDay: publishedChapter.unlockDay,
          }))
        )
    );
    const versionIds = [
      ...new Set(
        publishedBindings.map((item) => item.binding.assignmentVersionId)
      ),
    ];
    const versions = versionIds.length
      ? await tx
          .select()
          .from(assignmentVersion)
          .where(inArray(assignmentVersion.id, versionIds))
      : [];
    const versionById = new Map<string, (typeof versions)[number]>(
      versions.map((item: any) => [item.id, item])
    );
    const attachments = await loadAssignmentVersionAttachments(tx, versionIds);
    const rows = publishedBindings.map((item) => {
      const version = versionById.get(item.binding.assignmentVersionId);
      if (!version) {
        throw submissionError('ASSIGNMENT_NOT_FOUND', '作业发布版本不存在');
      }
      return {
        assignmentId: item.binding.assignmentId,
        assignmentName: version.name,
        assignmentContentHtml: serializeDocToHtml(version.contentDoc),
        assignmentContentText: serializeDocToText(version.contentDoc),
        assignmentContentDoc: version.contentDoc,
        assignmentAttachments:
          attachments.get(item.binding.assignmentVersionId) || [],
        lessonId: item.lessonId,
        lessonTitle: item.lessonTitle,
        courseId: input.courseId,
        accessPolicy,
        chapterUnlockDay: item.chapterUnlockDay,
        isPublished: true,
        courseVersionId: published.versionId,
        isCurrentCourseVersion: published.isCurrentVersion,
        publishedVersionId: item.binding.assignmentVersionId,
        availableFrom: item.binding.availableFrom
          ? new Date(item.binding.availableFrom)
          : null,
        dueAt: item.binding.dueAt ? new Date(item.binding.dueAt) : null,
        maxAttempts: item.binding.maxAttempts,
      } satisfies AssignmentContext;
    });

    let visibleRows = rows;
    if (hasActiveAccess && accessPolicy === 'restricted') {
      const elapsedDays = await getCourseElapsedDays(
        tx,
        input.userId,
        input.courseId,
        new Date()
      );
      visibleRows = rows.filter((item) =>
        isCourseChapterUnlocked(item.chapterUnlockDay, elapsedDays)
      );
    } else if (!hasActiveAccess) {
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
    const seenAssignmentIds = new Set<string>();
    visibleRows = visibleRows.filter((item) => {
      if (seenAssignmentIds.has(item.assignmentId)) return false;
      seenAssignmentIds.add(item.assignmentId);
      return true;
    });

    return {
      courseVersionId: published.versionId,
      isCurrentCourseVersion: published.isCurrentVersion,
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

type SubmissionContext = {
  submissionId: string;
  userId: string;
  assignmentId: string;
  courseId: string;
  accessPolicy: string;
  isPublished: boolean;
};

async function getSubmissionContext(query: any, submissionId: string) {
  const [context] = await query
    .select({
      submissionId: submission.id,
      userId: submission.userId,
      assignmentId: assignment.id,
      courseId: course.id,
      accessPolicy: courseVersion.accessPolicy,
      isPublished: course.isPublished,
    })
    .from(submission)
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .innerJoin(course, eq(course.id, assignment.courseId))
    .innerJoin(courseVersion, eq(courseVersion.id, course.publishedVersionId))
    .where(and(eq(submission.id, submissionId), isNull(course.deletedAt)))
    .limit(1);

  if (!context) {
    throw submissionError('SUBMISSION_NOT_FOUND', '提交不存在');
  }
  return context as SubmissionContext;
}

export async function getAssignmentCourseId(assignmentId: string) {
  return db().transaction(async (tx: any) => {
    const [target] = await tx
      .select({ courseId: assignment.courseId })
      .from(assignment)
      .where(and(eq(assignment.id, assignmentId), isNull(assignment.deletedAt)))
      .limit(1);
    if (!target?.courseId) {
      throw submissionError('ASSIGNMENT_NOT_FOUND', '作业不存在');
    }
    return target.courseId;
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
    .select({
      id: submissionAttachment.id,
      submissionId: submissionAttachment.submissionId,
      assetId: submissionAttachment.assetId,
      originalName: submissionAttachment.originalName,
      sizeBytes: submissionAttachment.sizeBytes,
      createdAt: submissionAttachment.createdAt,
      mimeType: mediaAsset.mimeType,
      kind: mediaAsset.kind,
      status: mediaAsset.status,
    })
    .from(submissionAttachment)
    .innerJoin(mediaAsset, eq(mediaAsset.id, submissionAttachment.assetId))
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

function isAttachmentUniqueConflict(error: unknown) {
  return isDatabaseUniqueConflict(error, [
    'uq_submission_attachment_asset',
    /submission_attachment\.asset_id/,
  ]);
}

async function assertSubmissionMediaScope(
  query: any,
  input: {
    assignmentId: string;
    userId: string;
    assets: any[];
    now: Date;
  }
) {
  const assignmentMediaIds = input.assets
    .filter((asset) =>
      asset.sourceKey.startsWith(`assignment-media/${input.userId}/`)
    )
    .map((asset) => asset.id);
  if (!assignmentMediaIds.length) return;

  const sessions = await query
    .select({
      assetId: mediaUploadSession.assetId,
      actorId: mediaUploadSession.actorId,
      scopeType: mediaUploadSession.scopeType,
      scopeId: mediaUploadSession.scopeId,
      status: mediaUploadSession.status,
      expiresAt: mediaUploadSession.expiresAt,
    })
    .from(mediaUploadSession)
    .where(
      and(
        inArray(mediaUploadSession.assetId, assignmentMediaIds),
        eq(mediaUploadSession.scopeType, 'assignment')
      )
    );
  const sessionByAssetId = new Map<
    string,
    { actorId: string; scopeId: string; status: string; expiresAt: Date }
  >(
    sessions.map(
      (session: any) =>
        [session.assetId, session] as [
          string,
          {
            actorId: string;
            scopeId: string;
            status: string;
            expiresAt: Date;
          },
        ]
    )
  );
  for (const assetId of assignmentMediaIds) {
    const session = sessionByAssetId.get(assetId);
    if (
      !session ||
      session.actorId !== input.userId ||
      session.scopeId !== input.assignmentId ||
      session.status !== 'completed' ||
      session.expiresAt <= input.now
    ) {
      throw submissionError(
        'SUBMISSION_ATTACHMENT_INVALID',
        '提交附件不属于当前用户或当前作业'
      );
    }
  }
}

function contentDocContainsAssetImageRow(doc: unknown): boolean {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false;
  const node = doc as { type?: unknown; content?: unknown[] };
  if (node.type === 'assetImageRow') return true;
  return (
    Array.isArray(node.content) &&
    node.content.some(contentDocContainsAssetImageRow)
  );
}

export async function createSubmission(input: {
  assignmentId: string;
  userId: string;
  courseVersionId?: string;
  lessonId?: string;
  contentDoc?: unknown;
  contentHtml?: unknown;
  documentSchemaVersion?: unknown;
  expectedAssignmentVersionId: unknown;
  auditContext?: SubmissionAuditContext;
}) {
  // Frozen spec §12: content_doc is the source of truth; legacy HTML clients
  // are converted server-side into a safe paragraph projection.
  const contentDoc =
    input.contentDoc !== undefined && input.contentDoc !== null
      ? assertSubmissionContentDoc(input.contentDoc)
      : htmlToSubmissionDoc(assertSubmissionContent(input.contentHtml));
  // assignment-media-lifecycle-fix-v1 §4.4：提交版本号与内容一致——客户端显式携带
  // 优先；缺失时服务端按正文是否含 assetImageRow 自动判定（含 → 2，否则 1）。
  const documentSchemaVersion =
    input.documentSchemaVersion === undefined ||
    input.documentSchemaVersion === null
      ? contentDocContainsAssetImageRow(contentDoc)
        ? ASSIGNMENT_DOC_SCHEMA_VERSION
        : SUBMISSION_DOC_SCHEMA_VERSION
      : assertSubmissionDocumentSchemaVersion(input.documentSchemaVersion);
  const contentHtml = serializeDocToHtml(contentDoc);
  const mediaRefs = extractAssetReferences(contentDoc);
  const uniqueAttachmentAssetIds = [
    ...new Set(mediaRefs.map((ref) => ref.assetId)),
  ];

  try {
    return await db().transaction(async (tx: any) => {
      const { context, hasActiveAccess } =
        await resolveLearnerAssignmentContext(tx, input);
      if (!context.isCurrentCourseVersion) {
        throw submissionError(
          'COURSE_VERSION_CHANGED',
          '课程发布版本已变化，请刷新后重试'
        );
      }
      if (!context.isPublished) {
        throw submissionError('COURSE_NOT_PUBLISHED', '课程尚未发布');
      }
      if (context.accessPolicy === 'restricted') {
        if (!hasActiveAccess) {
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

      if (!context.publishedVersionId) {
        throw submissionError('ASSIGNMENT_NOT_AVAILABLE', '作业当前不可提交');
      }
      if (
        typeof input.expectedAssignmentVersionId !== 'string' ||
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
      assertMediaReferences({
        refs: mediaRefs,
        assets,
        learnerOwnerId: input.userId,
        requireReady: true,
      });
      for (const asset of assets) {
        const assignmentMedia = asset.sourceKey.startsWith(
          `assignment-media/${input.userId}/`
        );
        if (
          asset.bucketClass !== 'private-business' ||
          asset.ownerUserId !== input.userId ||
          !assignmentMedia
        ) {
          throw submissionError(
            'SUBMISSION_ATTACHMENT_INVALID',
            '提交附件不是当前用户可用的作业媒体'
          );
        }
        const pendingExpiresAt = asset.pendingExpiresAt
          ? new Date(asset.pendingExpiresAt)
          : null;
        if (
          !pendingExpiresAt ||
          !Number.isFinite(pendingExpiresAt.getTime()) ||
          pendingExpiresAt <= submittedAt
        ) {
          throw submissionError(
            'SUBMISSION_ATTACHMENT_INVALID',
            '提交附件已绑定或已过期，请重新上传'
          );
        }
      }

      await assertSubmissionMediaScope(tx, {
        assignmentId: input.assignmentId,
        userId: input.userId,
        assets,
        now: submittedAt,
      });

      if (assets.length) {
        const claimedAssets = await tx
          .update(mediaAsset)
          .set({ pendingExpiresAt: null, updatedAt: submittedAt })
          .where(
            and(
              inArray(mediaAsset.id, uniqueAttachmentAssetIds),
              eq(mediaAsset.ownerUserId, input.userId),
              eq(mediaAsset.status, 'ready'),
              isNull(mediaAsset.deletedAt),
              gt(mediaAsset.pendingExpiresAt, submittedAt)
            )
          )
          .returning({ id: mediaAsset.id });
        if (claimedAssets.length !== uniqueAttachmentAssetIds.length) {
          throw submissionError(
            'SUBMISSION_ATTACHMENT_INVALID',
            '提交附件已被其他请求使用或已过期，请重新上传'
          );
        }
      }

      const submissionId = getUuid();
      await tx.insert(submission).values({
        id: submissionId,
        assignmentId: input.assignmentId,
        userId: input.userId,
        attemptNo,
        contentHtml,
        contentDoc,
        documentSchemaVersion,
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
            originalName: asset.originalName || asset.title || asset.id,
            sizeBytes: asset.sizeBytes ?? 0,
            createdAt: submittedAt,
          }))
        );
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
          mediaRefs: mediaRefs.map((ref) => ref.assetId),
          documentSchemaVersion,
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
    if (
      isDatabaseUniqueConflict(error, 'uq_submission_assignment_user_attempt')
    ) {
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
    await assertAssignmentLessonUnlocked(
      tx,
      input.userId,
      context,
      hasActiveAccess
    );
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

/**
 * Frozen spec §15: full submission detail for the grading page (content_doc,
 * media attachments with MIME/status, latest review). Course-level permission
 * is enforced by the route before this call.
 */
export async function getAdminSubmissionDetail(submissionId: string) {
  return db().transaction(async (tx: any) => {
    const [row] = await tx
      .select({
        id: submission.id,
        assignmentId: submission.assignmentId,
        assignmentVersionId: submission.assignmentVersionId,
        courseId: assignment.courseId,
        userId: submission.userId,
        userName: user.name,
        userEmail: user.email,
        attemptNo: submission.attemptNo,
        contentHtml: submission.contentHtml,
        contentDoc: submission.contentDoc,
        documentSchemaVersion: submission.documentSchemaVersion,
        isLate: submission.isLate,
        submittedAt: submission.submittedAt,
      })
      .from(submission)
      .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
      .innerJoin(user, eq(user.id, submission.userId))
      .where(eq(submission.id, submissionId))
      .limit(1);
    if (!row) {
      throw submissionError('SUBMISSION_NOT_FOUND', '提交不存在');
    }
    const [hydrated] = await hydrateSubmissions(tx, [row]);
    return hydrated;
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
        assignmentVersionId: submission.assignmentVersionId,
        userId: submission.userId,
        attemptNo: submission.attemptNo,
        contentHtml: submission.contentHtml,
        contentDoc: submission.contentDoc,
        documentSchemaVersion: submission.documentSchemaVersion,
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
        feedbackDoc: submissionReview.feedbackDoc,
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
