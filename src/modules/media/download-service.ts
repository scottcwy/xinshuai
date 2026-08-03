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
import { hasActiveCourseAccess } from '@/modules/course-access/service';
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
    // No current grant lookup belongs here: historical submissions remain readable.
    return signAttachment(context);
  });
}

export async function issueAdminAttachmentDownloadToken(attachmentId: string) {
  return db().transaction(async (tx: any) => {
    const context = await getAttachmentContext(tx, attachmentId);
    return signAttachment(context);
  });
}

async function getAssignmentAttachmentContext(tx: any, attachmentId: string) {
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
    .innerJoin(
      mediaAsset,
      eq(mediaAsset.id, assignmentVersionAttachment.assetId)
    )
    .where(
      and(
        eq(assignmentVersionAttachment.id, attachmentId),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (
    !context?.courseId ||
    (context.attachment.type !== 'image' &&
      context.attachment.type !== 'video') ||
    (context.asset.kind !== 'image' && context.asset.kind !== 'video') ||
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
    const isCurrent = published.snapshot.chapters.some((publishedChapter) =>
      publishedChapter.lessons.some((publishedLesson) =>
        publishedLesson.assignments.some(
          (binding) =>
            binding.assignmentId === context.assignmentId &&
            binding.assignmentVersionId === context.version.id
        )
      )
    );
    if (!isCurrent) return false;
    if (published.snapshot.accessPolicy === 'free') return true;
    if (published.snapshot.accessPolicy !== 'restricted') return false;
    return hasActiveCourseAccess(userId, context.courseId, new Date(), tx);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'NOT_FOUND' || code === 'COURSE_NOT_PUBLISHED') return false;
    throw error;
  }
}

export async function issueLearnerAssignmentAttachmentAccess(
  userId: string,
  attachmentId: string
) {
  return db().transaction(async (tx: any) => {
    const context = await getAssignmentAttachmentContext(tx, attachmentId);
    let allowed = await canReadCurrentAssignmentAttachment(tx, userId, context);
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

    const filename = safeDownloadName(
      context.attachment.title || context.asset.originalName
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
    return {
      downloadUrl,
      expiresAt: expiresAt.toISOString(),
      type: context.attachment.type,
    };
  });
}
