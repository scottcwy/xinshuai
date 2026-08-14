import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  assignmentVersion,
  assignmentVersionAttachment,
  mediaAsset,
  submission,
  submissionAttachment,
} from '@/config/db/schema';
import { listLearnerAssignmentAttachmentsForBatch } from '@/modules/media/download-service';
import { createR2SignedGetUrl } from '@/modules/media/r2';

export const ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS = 10 * 60;

// media-access-batch-and-rate-limit-v1 §5：单作业批量 payload 上界，超出截断（P2 分页另行实现）。
export const ASSIGNMENT_MEDIA_BATCH_MAX_ITEMS = 500;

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

async function signAssignmentMediaUrls(input: {
  asset: {
    bucketClass: string;
    sourceKey: string;
    originalName: string | null;
    mimeType: string | null;
    kind: string;
    id: string;
  };
}) {
  // inline 与 download 同 TTL、同签发，仅 Content-Disposition 不同
  // （media-access-batch-and-rate-limit-v1 §2.1-1）。
  const base = {
    bucketClass: input.asset.bucketClass as 'private-business',
    key: input.asset.sourceKey,
    expiresInSeconds: ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS,
  };
  const [inlineUrl, downloadUrl] = await Promise.all([
    createR2SignedGetUrl(base),
    createR2SignedGetUrl({
      ...base,
      responseContentDisposition: contentDisposition(
        input.asset.originalName || input.asset.id
      ),
    }),
  ]);
  return {
    inlineUrl,
    downloadUrl,
    expiresAt: new Date(
      Date.now() + ASSIGNMENT_MEDIA_ACCESS_TTL_SECONDS * 1000
    ).toISOString(),
    mimeType: input.asset.mimeType,
    kind: input.asset.kind,
  };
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
  const urls = await signAssignmentMediaUrls(input);
  return {
    url: disposition === 'download' ? urls.downloadUrl : urls.inlineUrl,
    disposition,
    expiresAt: urls.expiresAt,
    mimeType: urls.mimeType,
    kind: urls.kind,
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

/**
 * 学员端批量签发（media-access-batch-and-rate-limit-v1 §2.1-1）：
 * media[] = 已发布版本引用 ∪ 本人提交引用（按 assetId 去重，先版本后提交），
 * 过滤 status='ready' / deletedAt IS NULL / bucketClass='private-business'；
 * attachments[] 复用 issueLearnerAssignmentAttachmentAccess 的可见性判定。
 * 任一项签发失败即整体失败，不产生部分凭证。
 */
export async function issueLearnerAssignmentMediaBatch(input: {
  assignmentId: string;
  userId: string;
  versionId: string;
}) {
  return db().transaction(async (tx: any) => {
    const [assignmentRow] = await tx
      .select({
        publishedVersionId: assignment.publishedVersionId,
        deletedAt: assignment.deletedAt,
      })
      .from(assignment)
      .where(eq(assignment.id, input.assignmentId))
      .limit(1);
    if (
      !assignmentRow ||
      assignmentRow.deletedAt !== null ||
      assignmentRow.publishedVersionId !== input.versionId
    ) {
      throw accessError('ASSIGNMENT_NOT_PUBLISHED', '作业尚未发布');
    }

    // 已发布版本引用（extractAssetReferences 已保证覆盖 contentDoc 内全部资产）。
    const versionRefs = await tx
      .select({ assetId: assignmentVersionAttachment.assetId })
      .from(assignmentVersionAttachment)
      .where(
        eq(assignmentVersionAttachment.assignmentVersionId, input.versionId)
      )
      .orderBy(
        asc(assignmentVersionAttachment.sortOrder),
        asc(assignmentVersionAttachment.id)
      );
    // 本人提交引用。
    const submissionRefs = await tx
      .select({ assetId: submissionAttachment.assetId })
      .from(submissionAttachment)
      .innerJoin(
        submission,
        eq(submission.id, submissionAttachment.submissionId)
      )
      .where(
        and(
          eq(submission.assignmentId, input.assignmentId),
          eq(submission.userId, input.userId)
        )
      )
      .orderBy(
        asc(submissionAttachment.createdAt),
        asc(submissionAttachment.id)
      );

    const assetIds: string[] = [];
    const seen = new Set<string>();
    for (const ref of [...versionRefs, ...submissionRefs]) {
      if (!seen.has(ref.assetId)) {
        seen.add(ref.assetId);
        assetIds.push(ref.assetId);
      }
    }

    // §5：上限 500 截断（P2 分页另行实现）。
    // 先按 ready/deleted/bucket 过滤出有效资产、再截断，避免截断发生在过滤之前
    // 导致有效资产被静默丢弃、isTruncated 信号失真（审核 P2-1）。
    let media: Array<{
      id: string;
      kind: string;
      mimeType: string | null;
      inlineUrl: string;
      downloadUrl: string;
      expiresAt: string;
    }> = [];
    if (assetIds.length > 0) {
      const assets: Array<{
        id: string;
        bucketClass: string;
        sourceKey: string;
        originalName: string | null;
        mimeType: string | null;
        kind: string;
        status: string;
        ownerUserId: string | null;
        createdBy: string | null;
      }> = await tx
        .select({
          id: mediaAsset.id,
          bucketClass: mediaAsset.bucketClass,
          sourceKey: mediaAsset.sourceKey,
          originalName: mediaAsset.originalName,
          mimeType: mediaAsset.mimeType,
          kind: mediaAsset.kind,
          status: mediaAsset.status,
          ownerUserId: mediaAsset.ownerUserId,
          createdBy: mediaAsset.createdBy,
        })
        .from(mediaAsset)
        .where(
          and(
            inArray(mediaAsset.id, assetIds),
            eq(mediaAsset.status, 'ready'),
            isNull(mediaAsset.deletedAt),
            eq(mediaAsset.bucketClass, 'private-business')
          )
        );
      const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
      const boundedAssetIds = assetIds
        .filter((assetId) => assetsById.has(assetId))
        .slice(0, ASSIGNMENT_MEDIA_BATCH_MAX_ITEMS);
      media = await Promise.all(
        boundedAssetIds.map(async (assetId) => ({
          id: assetId,
          ...(await signAssignmentMediaUrls({
            asset: assetsById.get(assetId)!,
          })),
        }))
      );
    }

    const attachments = await listLearnerAssignmentAttachmentsForBatch({
      tx,
      userId: input.userId,
      assignmentId: input.assignmentId,
      versionId: input.versionId,
    });

    return { media, attachments };
  });
}
