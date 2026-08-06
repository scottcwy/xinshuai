import { and, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  assignmentVersion,
  assignmentVersionAttachment,
  mediaAsset,
  submission,
  submissionAttachment,
} from '@/config/db/schema';
import { createR2SignedGetUrl } from '@/modules/media/r2';

export const ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS = 10 * 60;

type AssignmentAccessError = Error & { code: string };

function accessError(code: string, message: string): AssignmentAccessError {
  const error = new Error(message) as AssignmentAccessError;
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

async function loadReferencedAsset(
  query: any,
  input: {
    assignmentId: string;
    assetId: string;
    userId?: string;
  }
) {
  const [asset] = await query
    .select({
      id: mediaAsset.id,
      bucketClass: mediaAsset.bucketClass,
      sourceKey: mediaAsset.sourceKey,
      originalName: mediaAsset.originalName,
      mimeType: mediaAsset.mimeType,
      kind: mediaAsset.kind,
      status: mediaAsset.status,
    })
    .from(mediaAsset)
    .where(and(eq(mediaAsset.id, input.assetId), isNull(mediaAsset.deletedAt)))
    .limit(1);
  if (
    !asset ||
    asset.status !== 'ready' ||
    asset.bucketClass !== 'private-business'
  ) {
    return null;
  }
  return asset;
}

/**
 * Admin/teacher scope: the asset must be referenced by any Assignment Version
 * or Submission of the assignment. Course-level permission is enforced by the
 * route before this call.
 */
export async function issueAdminAssignmentMediaAccess(input: {
  courseId: string;
  assignmentId: string;
  assetId: string;
  disposition?: 'inline' | 'download';
}) {
  return db().transaction(async (tx: any) => {
    const [assignmentRow] = await tx
      .select({ id: assignment.id })
      .from(assignment)
      .where(
        and(
          eq(assignment.id, input.assignmentId),
          eq(assignment.courseId, input.courseId),
          isNull(assignment.deletedAt)
        )
      )
      .limit(1);
    if (!assignmentRow) {
      throw accessError('NOT_FOUND', '作业不存在');
    }
    const asset = await loadReferencedAsset(tx, {
      assignmentId: input.assignmentId,
      assetId: input.assetId,
    });
    if (!asset) {
      throw accessError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    const [versionRef] = await tx
      .select({ id: assignmentVersionAttachment.id })
      .from(assignmentVersionAttachment)
      .innerJoin(
        assignmentVersion,
        eq(
          assignmentVersion.id,
          assignmentVersionAttachment.assignmentVersionId
        )
      )
      .innerJoin(assignment, eq(assignment.id, assignmentVersion.assignmentId))
      .where(
        and(
          eq(assignment.id, input.assignmentId),
          eq(assignment.courseId, input.courseId),
          eq(assignmentVersionAttachment.assetId, input.assetId)
        )
      )
      .limit(1);
    const [submissionRef] = await tx
      .select({ id: submissionAttachment.id })
      .from(submissionAttachment)
      .innerJoin(
        submission,
        eq(submission.id, submissionAttachment.submissionId)
      )
      .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
      .where(
        and(
          eq(submission.assignmentId, input.assignmentId),
          eq(assignment.courseId, input.courseId),
          eq(submissionAttachment.assetId, input.assetId)
        )
      )
      .limit(1);
    if (!versionRef && !submissionRef) {
      throw accessError('NOT_FOUND', '媒体资产不属于该作业');
    }

    const disposition =
      input.disposition === 'download' ? 'download' : 'inline';
    const url = await createR2SignedGetUrl({
      bucketClass: 'private-business',
      key: asset.sourceKey,
      expiresInSeconds: ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS,
      ...(disposition === 'download'
        ? {
            responseContentDisposition: contentDisposition(
              asset.originalName || asset.id
            ),
          }
        : {}),
    });
    return {
      url,
      disposition,
      expiresAt: new Date(
        Date.now() + ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS * 1000
      ).toISOString(),
      mimeType: asset.mimeType,
      kind: asset.kind,
    };
  });
}

/**
 * Learner scope: the asset must be referenced by the currently published
 * version or by one of the learner's own submissions for the assignment.
 * The route already asserted the learner can access/upload the assignment.
 */
export async function issueLearnerAssignmentMediaAccess(input: {
  assignmentId: string;
  userId: string;
  assetId: string;
  disposition?: 'inline' | 'download';
}) {
  return db().transaction(async (tx: any) => {
    const asset = await loadReferencedAsset(tx, {
      assignmentId: input.assignmentId,
      assetId: input.assetId,
    });
    if (!asset) {
      throw accessError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    const [publishedRef] = await tx
      .select({ id: assignmentVersionAttachment.id })
      .from(assignmentVersionAttachment)
      .innerJoin(
        assignmentVersion,
        eq(
          assignmentVersion.id,
          assignmentVersionAttachment.assignmentVersionId
        )
      )
      .innerJoin(assignment, eq(assignment.id, assignmentVersion.assignmentId))
      .where(
        and(
          eq(assignment.id, input.assignmentId),
          eq(assignment.publishedVersionId, assignmentVersion.id),
          eq(assignmentVersionAttachment.assetId, input.assetId)
        )
      )
      .limit(1);
    const [ownSubmissionRef] = await tx
      .select({ id: submissionAttachment.id })
      .from(submissionAttachment)
      .innerJoin(
        submission,
        eq(submission.id, submissionAttachment.submissionId)
      )
      .where(
        and(
          eq(submission.assignmentId, input.assignmentId),
          eq(submission.userId, input.userId),
          eq(submissionAttachment.assetId, input.assetId)
        )
      )
      .limit(1);
    if (!publishedRef && !ownSubmissionRef) {
      throw accessError('COURSE_ACCESS_REQUIRED', '当前无权访问该媒体');
    }

    const disposition =
      input.disposition === 'download' ? 'download' : 'inline';
    const url = await createR2SignedGetUrl({
      bucketClass: 'private-business',
      key: asset.sourceKey,
      expiresInSeconds: ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS,
      ...(disposition === 'download'
        ? {
            responseContentDisposition: contentDisposition(
              asset.originalName || asset.id
            ),
          }
        : {}),
    });
    return {
      url,
      disposition,
      expiresAt: new Date(
        Date.now() + ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS * 1000
      ).toISOString(),
      mimeType: asset.mimeType,
      kind: asset.kind,
    };
  });
}
