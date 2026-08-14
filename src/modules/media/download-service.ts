import { and, asc, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  assignmentVersion,
  assignmentVersionAttachment,
  course,
  courseVersion,
  mediaAsset,
  submission,
  submissionAttachment,
} from '@/config/db/schema';
import {
  getCourseElapsedDays,
  hasActiveCourseAccess,
  isCourseChapterUnlocked,
} from '@/modules/course-access/service';
import { loadPublishedCourseSnapshot } from '@/modules/courses/lifecycle-service';
import { createR2SignedGetUrl } from '@/modules/media/r2';

export const ATTACHMENT_DOWNLOAD_TTL_SECONDS = 10 * 60;

type DownloadServiceError = Error & { code: string };

function downloadError(code: string, message: string): DownloadServiceError {
  const error = new Error(message) as DownloadServiceError;
  error.code = code;
  return error;
}

function safeDownloadName(value: unknown) {
  const normalized =
    typeof value === 'string'
      ? value.replace(/[\u0000-\u001f\u007f"\\]/g, '_').trim()
      : '';
  return normalized.slice(0, 180) || 'attachment';
}

function contentDisposition(filename: string) {
  return `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function getAttachmentContext(tx: any, attachmentId: string) {
  const [context] = await tx
    .select({
      attachment: submissionAttachment,
      submission: submission,
      courseId: course.id,
      accessPolicy: courseVersion.accessPolicy,
      asset: mediaAsset,
    })
    .from(submissionAttachment)
    .innerJoin(submission, eq(submission.id, submissionAttachment.submissionId))
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .innerJoin(course, eq(course.id, assignment.courseId))
    .innerJoin(courseVersion, eq(courseVersion.id, course.publishedVersionId))
    .innerJoin(mediaAsset, eq(mediaAsset.id, submissionAttachment.assetId))
    .where(
      and(
        eq(submissionAttachment.id, attachmentId),
        isNull(course.deletedAt),
        isNull(mediaAsset.deletedAt)
      )
    )
    .orderBy(asc(course.id))
    .limit(1);
  if (!context) {
    throw downloadError('NOT_FOUND', '提交附件不存在');
  }
  const legacyAttachmentKey =
    context.asset.kind === 'attachment' &&
    typeof context.asset.sourceKey === 'string' &&
    context.asset.sourceKey.startsWith(
      `attachments/${context.submission.userId}/`
    );
  const assignmentMediaKey =
    typeof context.asset.sourceKey === 'string' &&
    context.asset.sourceKey.startsWith(
      `assignment-media/${context.submission.userId}/`
    );
  if (
    context.asset.bucketClass !== 'private-business' ||
    context.asset.status !== 'ready' ||
    context.asset.ownerUserId !== context.submission.userId ||
    (!legacyAttachmentKey && !assignmentMediaKey)
  ) {
    throw downloadError('SUBMISSION_ATTACHMENT_NOT_OWNED', '提交附件无权下载');
  }
  return context;
}

async function signAttachment(context: any) {
  const filename = safeDownloadName(
    context.attachment.originalName || context.asset.originalName
  );
  const expiresAt = new Date(
    Date.now() + ATTACHMENT_DOWNLOAD_TTL_SECONDS * 1000
  );
  const downloadUrl = await createR2SignedGetUrl({
    bucketClass: 'private-business',
    key: context.asset.sourceKey,
    expiresInSeconds: ATTACHMENT_DOWNLOAD_TTL_SECONDS,
    responseContentDisposition: contentDisposition(filename),
  });
  return { downloadUrl, expiresAt: expiresAt.toISOString() };
}

/**
 * 作业案例附件双 URL 签发（assignment-attachment-preview-v1）：
 * inlineUrl 无 attachment 头（浏览器内联/播放，支持 Range）；downloadUrl
 * 保留 attachment 头。两者同 TTL、同签发，expiresAt/mimeType/kind 一并返回；
 * type 保留（deprecated，兼容既有 API 文档与旧客户端），新增 kind 以 asset.kind 为准。
 */
async function signAttachmentAccess(context: any) {
  const filename = safeDownloadName(
    context.attachment.title || context.asset.originalName
  );
  const expiresAt = new Date(
    Date.now() + ATTACHMENT_DOWNLOAD_TTL_SECONDS * 1000
  );
  const [inlineUrl, downloadUrl] = await Promise.all([
    createR2SignedGetUrl({
      bucketClass: 'private-business',
      key: context.asset.sourceKey,
      expiresInSeconds: ATTACHMENT_DOWNLOAD_TTL_SECONDS,
    }),
    createR2SignedGetUrl({
      bucketClass: 'private-business',
      key: context.asset.sourceKey,
      expiresInSeconds: ATTACHMENT_DOWNLOAD_TTL_SECONDS,
      responseContentDisposition: contentDisposition(filename),
    }),
  ]);
  return {
    inlineUrl,
    downloadUrl,
    expiresAt: expiresAt.toISOString(),
    mimeType: context.asset.mimeType,
    kind: context.asset.kind,
    // deprecated：旧契约字段，保留兼容；新增字段统一以 kind 为准。
    type: context.attachment.type,
  };
}

export async function getSubmissionAttachmentCourseId(attachmentId: string) {
  return db().transaction(async (tx: any) => {
    const context = await getAttachmentContext(tx, attachmentId);
    return context.courseId;
  });
}

export async function issueLearnerAttachmentDownloadToken(
  userId: string,
  attachmentId: string
) {
  return db().transaction(async (tx: any) => {
    const context = await getAttachmentContext(tx, attachmentId);
    if (context.submission.userId !== userId) {
      throw downloadError(
        'SUBMISSION_ATTACHMENT_NOT_OWNED',
        '提交附件无权下载'
      );
    }
    // 历史提交仍保持可读；仅当当前存在有效资格且所在章节未解锁时拦截。
    if (context.accessPolicy === 'restricted') {
      const hasAccess = await hasActiveCourseAccess(
        userId,
        context.courseId,
        new Date(),
        tx
      );
      if (hasAccess) {
        const published = await loadPublishedCourseSnapshot(
          tx,
          context.courseId
        );
        const chapter = published.snapshot.chapters.find((publishedChapter) =>
          publishedChapter.lessons.some((publishedLesson) =>
            publishedLesson.assignments.some(
              (binding) =>
                binding.assignmentId === context.submission.assignmentId
            )
          )
        );
        if (chapter) {
          const elapsedDays = await getCourseElapsedDays(
            tx,
            userId,
            context.courseId,
            new Date()
          );
          if (!isCourseChapterUnlocked(chapter.unlockDay, elapsedDays)) {
            throw downloadError('LESSON_LOCKED', '章节尚未解锁');
          }
        }
      }
    }
    return signAttachment(context);
  });
}

export async function issueAdminAttachmentDownloadToken(attachmentId: string) {
  return db().transaction(async (tx: any) => {
    const context = await getAttachmentContext(tx, attachmentId);
    return signAttachment(context);
  });
}

async function getAssignmentAttachmentContext(
  tx: any,
  attachmentId: string,
  options: { assignmentId?: string; courseId?: string } = {}
) {
  const [context] = await tx
    .select({
      attachment: assignmentVersionAttachment,
      version: assignmentVersion,
      assignmentId: assignment.id,
      courseId: assignment.courseId,
      asset: mediaAsset,
    })
    .from(assignmentVersionAttachment)
    .innerJoin(
      assignmentVersion,
      eq(assignmentVersion.id, assignmentVersionAttachment.assignmentVersionId)
    )
    .innerJoin(assignment, eq(assignment.id, assignmentVersion.assignmentId))
    .innerJoin(course, eq(course.id, assignment.courseId))
    .innerJoin(
      mediaAsset,
      eq(mediaAsset.id, assignmentVersionAttachment.assetId)
    )
    .where(
      and(
        eq(assignmentVersionAttachment.id, attachmentId),
        ...(options.assignmentId
          ? [eq(assignment.id, options.assignmentId)]
          : []),
        ...(options.courseId
          ? [eq(assignment.courseId, options.courseId)]
          : []),
        isNull(assignment.deletedAt),
        isNull(course.deletedAt),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (
    !context?.courseId ||
    (context.attachment.type !== 'image' &&
      context.attachment.type !== 'video' &&
      context.attachment.type !== 'attachment') ||
    (context.asset.kind !== 'image' &&
      context.asset.kind !== 'video' &&
      context.asset.kind !== 'attachment') ||
    context.asset.bucketClass !== 'private-business' ||
    context.asset.status !== 'ready' ||
    typeof context.asset.sourceKey !== 'string'
  ) {
    throw downloadError('NOT_FOUND', '作业附件不存在');
  }
  return context;
}

async function canReadCurrentAssignmentAttachment(
  tx: any,
  userId: string,
  context: Awaited<ReturnType<typeof getAssignmentAttachmentContext>>
) {
  try {
    const published = await loadPublishedCourseSnapshot(tx, context.courseId);
    let chapterUnlockDay: number | null = null;
    const isCurrent = published.snapshot.chapters.some((publishedChapter) => {
      const matched = publishedChapter.lessons.some((publishedLesson) =>
        publishedLesson.assignments.some(
          (binding) =>
            binding.assignmentId === context.assignmentId &&
            binding.assignmentVersionId === context.version.id
        )
      );
      if (matched) chapterUnlockDay = publishedChapter.unlockDay;
      return matched;
    });
    if (!isCurrent) return { allowed: false, chapterUnlockDay: null };
    if (published.snapshot.accessPolicy === 'free') {
      return { allowed: true, chapterUnlockDay: null };
    }
    if (published.snapshot.accessPolicy !== 'restricted') {
      return { allowed: false, chapterUnlockDay: null };
    }
    const allowed = await hasActiveCourseAccess(
      userId,
      context.courseId,
      new Date(),
      tx
    );
    return { allowed, chapterUnlockDay };
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'NOT_FOUND' || code === 'COURSE_NOT_PUBLISHED') {
      return { allowed: false, chapterUnlockDay: null };
    }
    throw error;
  }
}

async function assertLearnerAttachmentVisibility(
  tx: any,
  userId: string,
  context: AssignmentAttachmentContext
) {
  const current = await canReadCurrentAssignmentAttachment(tx, userId, context);
  let allowed = current.allowed;
  if (!allowed) {
    const [ownHistoricalSubmission] = await tx
      .select({ id: submission.id })
      .from(submission)
      .where(
        and(
          eq(submission.userId, userId),
          eq(submission.assignmentId, context.assignmentId),
          eq(submission.assignmentVersionId, context.version.id)
        )
      )
      .limit(1);
    allowed = Boolean(ownHistoricalSubmission);
  }
  if (!allowed) {
    throw downloadError('COURSE_ACCESS_REQUIRED', '当前无权访问该作业附件');
  }
  if (current.allowed && current.chapterUnlockDay !== null) {
    const elapsedDays = await getCourseElapsedDays(
      tx,
      userId,
      context.courseId,
      new Date()
    );
    if (!isCourseChapterUnlocked(current.chapterUnlockDay, elapsedDays)) {
      throw downloadError('LESSON_LOCKED', '章节尚未解锁');
    }
  }
}

export async function issueLearnerAssignmentAttachmentAccess(
  userId: string,
  attachmentId: string
) {
  return db().transaction(async (tx: any) => {
    const context = await getAssignmentAttachmentContext(tx, attachmentId);
    await assertLearnerAttachmentVisibility(tx, userId, context);
    return signAttachmentAccess(context);
  });
}

/**
 * 管理端作业案例附件 access（assignment-attachment-preview-v1）：
 * requireCoursePermission(assignments.read) 由路由层负责；这里校验附件属于
 * 该课程作业（assignmentId + courseId），asset 必须 ready 且未删除。
 * 不受章节解锁/availableFrom 限制——教师管理视角可直接预览/播放/下载。
 */
export async function issueAdminAssignmentAttachmentAccess(input: {
  courseId: string;
  assignmentId: string;
  attachmentId: string;
}) {
  return db().transaction(async (tx: any) => {
    const context = await getAssignmentAttachmentContext(
      tx,
      input.attachmentId,
      { assignmentId: input.assignmentId, courseId: input.courseId }
    );
    return signAttachmentAccess(context);
  });
}

type AssignmentAttachmentContext = Awaited<
  ReturnType<typeof getAssignmentAttachmentContext>
>;

/**
 * 批量端点 attachments[] 可见性枚举（media-access-batch-and-rate-limit-v1 §2.1）：
 * 仅返回当前用户可见的作业版本附件（当前可见 / 本人历史提交 / 章节解锁），
 * 判定与单端点 issueLearnerAssignmentAttachmentAccess 一致；不可见项静默跳过。
 * 任一可见项签发失败（对象存储错误）则整体抛错，不产生部分凭证。
 */
export async function listLearnerAssignmentAttachmentsForBatch(input: {
  tx: any;
  userId: string;
  assignmentId: string;
  versionId: string;
}): Promise<
  Array<{
    id: string;
    kind: string;
    mimeType: string | null;
    inlineUrl: string;
    downloadUrl: string;
    expiresAt: string;
  }>
> {
  const [assignmentRow] = await input.tx
    .select({
      courseId: assignment.courseId,
      publishedVersionId: assignment.publishedVersionId,
    })
    .from(assignment)
    .where(eq(assignment.id, input.assignmentId))
    .limit(1);
  if (!assignmentRow || assignmentRow.publishedVersionId !== input.versionId) {
    throw downloadError('ASSIGNMENT_NOT_PUBLISHED', '作业尚未发布');
  }

  const rows: AssignmentAttachmentContext[] = await input.tx
    .select({
      attachment: assignmentVersionAttachment,
      version: assignmentVersion,
      assignmentId: assignment.id,
      courseId: assignment.courseId,
      asset: mediaAsset,
    })
    .from(assignmentVersionAttachment)
    .innerJoin(
      assignmentVersion,
      eq(assignmentVersion.id, assignmentVersionAttachment.assignmentVersionId)
    )
    .innerJoin(assignment, eq(assignment.id, assignmentVersion.assignmentId))
    .innerJoin(
      mediaAsset,
      eq(mediaAsset.id, assignmentVersionAttachment.assetId)
    )
    .where(
      and(
        eq(assignment.id, input.assignmentId),
        eq(assignmentVersion.id, input.versionId),
        isNull(mediaAsset.deletedAt)
      )
    )
    .orderBy(
      asc(assignmentVersionAttachment.sortOrder),
      asc(assignmentVersionAttachment.id)
    );
  const contexts = rows.filter(
    (row): row is AssignmentAttachmentContext =>
      (row.attachment.type === 'image' ||
        row.attachment.type === 'video' ||
        row.attachment.type === 'attachment') &&
      (row.asset.kind === 'image' ||
        row.asset.kind === 'video' ||
        row.asset.kind === 'attachment') &&
      row.asset.bucketClass === 'private-business' &&
      row.asset.status === 'ready' &&
      typeof row.asset.sourceKey === 'string'
  );
  if (contexts.length === 0) return [];

  let published;
  try {
    published = await loadPublishedCourseSnapshot(
      input.tx,
      assignmentRow.courseId
    );
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'NOT_FOUND' || code === 'COURSE_NOT_PUBLISHED') return [];
    throw error;
  }

  let chapterUnlockDay: number | null = null;
  const isCurrent = published.snapshot.chapters.some((publishedChapter) =>
    publishedChapter.lessons.some((publishedLesson) =>
      publishedLesson.assignments.some(
        (binding) =>
          binding.assignmentId === input.assignmentId &&
          binding.assignmentVersionId === input.versionId
      )
    )
  );
  if (isCurrent) {
    const chapter = published.snapshot.chapters.find((publishedChapter) =>
      publishedChapter.lessons.some((publishedLesson) =>
        publishedLesson.assignments.some(
          (binding) =>
            binding.assignmentId === input.assignmentId &&
            binding.assignmentVersionId === input.versionId
        )
      )
    );
    chapterUnlockDay = chapter?.unlockDay ?? null;
  }

  const accessPolicy = published.snapshot.accessPolicy;
  const hasActiveAccess =
    accessPolicy === 'free' ||
    (accessPolicy === 'restricted' &&
      (await hasActiveCourseAccess(
        input.userId,
        assignmentRow.courseId,
        new Date(),
        input.tx
      )));

  const [ownHistoricalSubmission] = await input.tx
    .select({ id: submission.id })
    .from(submission)
    .where(
      and(
        eq(submission.userId, input.userId),
        eq(submission.assignmentId, input.assignmentId),
        eq(submission.assignmentVersionId, input.versionId)
      )
    )
    .limit(1);
  const hasOwnHistoricalSubmission = Boolean(ownHistoricalSubmission);

  // 与单端点 canReadCurrentAssignmentAttachment 对齐：free 策略不做解锁检查
  // （单端点 free 分支直接放行且 chapterUnlockDay 为 null），只有 restricted 且
  // 当前有效资格的章节才判解锁（审核 P1-1）。
  const chapterCheckRequired =
    isCurrent &&
    chapterUnlockDay !== null &&
    accessPolicy === 'restricted' &&
    hasActiveAccess;
  const elapsedDays = chapterCheckRequired
    ? await getCourseElapsedDays(
        input.tx,
        input.userId,
        assignmentRow.courseId,
        new Date()
      )
    : 0;

  const visible = contexts.filter((context) => {
    const currentAllowed =
      isCurrent &&
      (accessPolicy === 'free' ||
        (accessPolicy === 'restricted' && hasActiveAccess));
    if (!currentAllowed && !hasOwnHistoricalSubmission) return false;
    if (
      chapterCheckRequired &&
      !isCourseChapterUnlocked(chapterUnlockDay as number, elapsedDays)
    ) {
      return false;
    }
    return true;
  });

  return Promise.all(
    visible.map(async (context) => ({
      id: context.attachment.id,
      ...(await signAttachmentAccess(context)),
    }))
  );
}
