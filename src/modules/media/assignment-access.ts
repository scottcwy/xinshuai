import { and, eq, isNull } from 'drizzle-orm';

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

function contentDisposition(filename: string) {
  return `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function loadAssignmentMediaAsset(
  query: any,
  assetId: string,
  requireReady: boolean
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
      errorCode: mediaAsset.errorCode,
      errorMessage: mediaAsset.errorMessage,
      ownerUserId: mediaAsset.ownerUserId,
      createdBy: mediaAsset.createdBy,
    })
    .from(mediaAsset)
    .where(and(eq(mediaAsset.id, assetId), isNull(mediaAsset.deletedAt)))
    .limit(1);
  if (
    !asset ||
    (requireReady && asset.status !== 'ready') ||
    asset.bucketClass !== 'private-business'
  ) {
    return null;
  }
  return asset;
}

async function hasPublishedVersionRef(
  tx: any,
  input: { assignmentId: string; assetId: string }
) {
  const [ref] = await tx
    .select({ id: assignmentVersionAttachment.id })
    .from(assignmentVersionAttachment)
    .innerJoin(
      assignmentVersion,
      eq(assignmentVersion.id, assignmentVersionAttachment.assignmentVersionId)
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
  return Boolean(ref);
}

async function hasAnyVersionRef(
  tx: any,
  input: { assignmentId: string; courseId?: string; assetId: string }
) {
  const [ref] = await tx
    .select({ id: assignmentVersionAttachment.id })
    .from(assignmentVersionAttachment)
    .innerJoin(
      assignmentVersion,
      eq(assignmentVersion.id, assignmentVersionAttachment.assignmentVersionId)
    )
    .innerJoin(assignment, eq(assignment.id, assignmentVersion.assignmentId))
    .where(
      and(
        eq(assignment.id, input.assignmentId),
        ...(input.courseId ? [eq(assignment.courseId, input.courseId)] : []),
        eq(assignmentVersionAttachment.assetId, input.assetId)
      )
    )
    .limit(1);
  return Boolean(ref);
}

async function hasOwnSubmissionRef(
  tx: any,
  input: { assignmentId: string; userId: string; assetId: string }
) {
  const [ref] = await tx
    .select({ id: submissionAttachment.id })
    .from(submissionAttachment)
    .innerJoin(submission, eq(submission.id, submissionAttachment.submissionId))
    .where(
      and(
        eq(submission.assignmentId, input.assignmentId),
        eq(submission.userId, input.userId),
        eq(submissionAttachment.assetId, input.assetId)
      )
    )
    .limit(1);
  return Boolean(ref);
}

async function hasAnySubmissionRef(
  tx: any,
  input: { assignmentId: string; courseId?: string; assetId: string }
) {
  const [ref] = await tx
    .select({ id: submissionAttachment.id })
    .from(submissionAttachment)
    .innerJoin(submission, eq(submission.id, submissionAttachment.submissionId))
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .where(
      and(
        eq(submission.assignmentId, input.assignmentId),
        ...(input.courseId ? [eq(assignment.courseId, input.courseId)] : []),
        eq(submissionAttachment.assetId, input.assetId)
      )
    )
    .limit(1);
  return Boolean(ref);
}

async function signAssignmentMediaUrl(input: {
  asset: {
    bucketClass: string;
    sourceKey: string;
    originalName: string | null;
    mimeType: string | null;
    kind: string;
    id: string;
  };
  disposition: 'inline' | 'download';
}) {
  const disposition = input.disposition === 'download' ? 'download' : 'inline';
  const url = await createR2SignedGetUrl({
    bucketClass: input.asset.bucketClass as 'private-business',
    key: input.asset.sourceKey,
    expiresInSeconds: ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS,
    ...(disposition === 'download'
      ? {
          responseContentDisposition: contentDisposition(
            input.asset.originalName || input.asset.id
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
    mimeType: input.asset.mimeType,
    kind: input.asset.kind,
  };
}

/**
 * Admin/teacher scope: the asset must be owned by the caller (createdBy) or
 * referenced by any Assignment Version or Submission of the assignment.
 * Course-level permission is enforced by the route before this call.
 */
export async function issueAdminAssignmentMediaAccess(input: {
  courseId: string;
  assignmentId: string;
  userId: string;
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
    const asset = await loadAssignmentMediaAsset(tx, input.assetId, true);
    if (!asset) {
      throw accessError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    const allowed =
      asset.createdBy === input.userId ||
      (await hasAnyVersionRef(tx, {
        assignmentId: input.assignmentId,
        courseId: input.courseId,
        assetId: input.assetId,
      })) ||
      (await hasAnySubmissionRef(tx, {
        assignmentId: input.assignmentId,
        courseId: input.courseId,
        assetId: input.assetId,
      }));
    if (!allowed) {
      throw accessError('NOT_FOUND', '媒体资产不属于该作业');
    }
    return signAssignmentMediaUrl({
      asset,
      disposition: input.disposition ?? 'inline',
    });
  });
}

/**
 * Learner scope: the asset must be owned by the learner (ownerUserId) or
 * referenced by the currently published version or by one of the learner's
 * own submissions for the assignment. The route already asserted the learner
 * can access/upload the assignment.
 */
export async function issueLearnerAssignmentMediaAccess(input: {
  assignmentId: string;
  userId: string;
  assetId: string;
  disposition?: 'inline' | 'download';
}) {
  return db().transaction(async (tx: any) => {
    const asset = await loadAssignmentMediaAsset(tx, input.assetId, true);
    if (!asset) {
      throw accessError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    const allowed =
      asset.ownerUserId === input.userId ||
      (await hasPublishedVersionRef(tx, {
        assignmentId: input.assignmentId,
        assetId: input.assetId,
      })) ||
      (await hasOwnSubmissionRef(tx, {
        assignmentId: input.assignmentId,
        userId: input.userId,
        assetId: input.assetId,
      }));
    if (!allowed) {
      throw accessError('COURSE_ACCESS_REQUIRED', '当前无权访问该媒体');
    }
    return signAssignmentMediaUrl({
      asset,
      disposition: input.disposition ?? 'inline',
    });
  });
}

/**
 * Assignment media status for editor polling. Returns the asset status and a
 * safe error summary; scope is the same as the access routes (owner or
 * assignment reference), so a just-uploaded asset is visible to its owner
 * before the assignment version is saved.
 */
export async function getAssignmentMediaStatus(input: {
  assignmentId: string;
  userId: string;
  assetId: string;
  mode: 'admin' | 'learner';
  courseId?: string;
}) {
  return db().transaction(async (tx: any) => {
    const asset = await loadAssignmentMediaAsset(tx, input.assetId, false);
    if (!asset) {
      throw accessError('NOT_FOUND', '媒体资产不存在或不可用');
    }
    const allowed =
      input.mode === 'admin'
        ? asset.createdBy === input.userId ||
          (await hasAnyVersionRef(tx, {
            assignmentId: input.assignmentId,
            courseId: input.courseId,
            assetId: input.assetId,
          })) ||
          (await hasAnySubmissionRef(tx, {
            assignmentId: input.assignmentId,
            courseId: input.courseId,
            assetId: input.assetId,
          }))
        : asset.ownerUserId === input.userId ||
          (await hasPublishedVersionRef(tx, {
            assignmentId: input.assignmentId,
            assetId: input.assetId,
          })) ||
          (await hasOwnSubmissionRef(tx, {
            assignmentId: input.assignmentId,
            userId: input.userId,
            assetId: input.assetId,
          }));
    if (!allowed) {
      throw accessError('COURSE_ACCESS_REQUIRED', '当前无权访问该媒体');
    }
    return {
      asset: {
        id: asset.id,
        status: asset.status,
        errorCode: asset.errorCode,
        errorMessage: asset.errorMessage,
        mimeType: asset.mimeType,
      },
    };
  });
}
