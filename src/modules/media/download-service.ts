import { and, asc, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  chapter,
  course,
  lesson,
  mediaAsset,
  submission,
  submissionAttachment,
} from '@/config/db/schema';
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
      accessPolicy: course.accessPolicy,
      asset: mediaAsset,
    })
    .from(submissionAttachment)
    .innerJoin(submission, eq(submission.id, submissionAttachment.submissionId))
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .innerJoin(lesson, eq(lesson.assignmentId, assignment.id))
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .innerJoin(course, eq(course.id, chapter.courseId))
    .innerJoin(mediaAsset, eq(mediaAsset.id, submissionAttachment.assetId))
    .where(
      and(
        eq(submissionAttachment.id, attachmentId),
        isNull(assignment.deletedAt),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt),
        isNull(course.deletedAt),
        isNull(mediaAsset.deletedAt)
      )
    )
    .orderBy(asc(course.id), asc(lesson.id))
    .limit(1);
  if (!context) {
    throw downloadError('NOT_FOUND', '提交附件不存在');
  }
  if (
    context.asset.kind !== 'attachment' ||
    context.asset.bucketClass !== 'private-business' ||
    context.asset.status !== 'ready' ||
    context.asset.ownerUserId !== context.submission.userId ||
    typeof context.asset.sourceKey !== 'string' ||
    !context.asset.sourceKey.startsWith(
      `attachments/${context.submission.userId}/`
    )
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
