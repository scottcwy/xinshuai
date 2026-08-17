import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  assignment,
  assignmentVersion,
  assignmentVersionAttachment,
  auditLog,
  chapter,
  course,
  lesson,
  lessonAssignment,
  mediaAsset,
  mediaUploadSession,
  submission,
  submissionAttachment,
  submissionReview,
  user,
} from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

import {
  assertAssignmentContentDoc,
  assertAssignmentName,
  assertInvalidationReason,
  assertMediaReferences,
  assertScheduleWindow,
  ASSIGNMENT_DOC_SCHEMA_VERSION,
  extractAssetReferences,
  mediaKindForAssetNode,
  normalizeScheduleInput,
  serializeDocToHtml,
  serializeDocToText,
  type MediaAssetReference,
} from './policy';

export type AssignmentAuditContext = {
  ip?: string | null;
  userAgent?: string | null;
};

type AssignmentServiceError = Error & { code: string };

function assignmentError(
  code: string,
  message: string
): AssignmentServiceError {
  const error = new Error(message) as AssignmentServiceError;
  error.code = code;
  return error;
}

async function getActiveAssignment(query: any, assignmentId: string) {
  const [row] = await query
    .select()
    .from(assignment)
    .where(and(eq(assignment.id, assignmentId), isNull(assignment.deletedAt)))
    .limit(1);
  if (!row) throw assignmentError('ASSIGNMENT_NOT_FOUND', '作业不存在');
  return row;
}

function requireAssignmentCourseId(row: { courseId: string | null }) {
  if (!row.courseId) {
    throw assignmentError(
      'ASSIGNMENT_COURSE_CONFLICT',
      '作业缺少课程归属，无法安全操作'
    );
  }
  return row.courseId;
}

async function getActiveCourseOrThrow(query: any, courseId: string) {
  const [row] = await query
    .select({ id: course.id })
    .from(course)
    .where(and(eq(course.id, courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!row) throw assignmentError('NOT_FOUND', '课程不存在');
  return row;
}

async function getActiveLessonWithCourse(query: any, lessonId: string) {
  const [row] = await query
    .select({
      lessonId: lesson.id,
      chapterId: chapter.id,
      courseId: chapter.courseId,
      legacyAssignmentId: lesson.assignmentId,
      updatedAt: lesson.updatedAt,
    })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(
      and(
        eq(lesson.id, lessonId),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt)
      )
    )
    .limit(1);
  if (!row) throw assignmentError('NOT_FOUND', '小节不存在');
  return row;
}

/** Object-level authorization helpers: routes must resolve the owning course. */
export async function getAssignmentCourseId(assignmentId: string) {
  const row = await getActiveAssignment(db(), assignmentId);
  return requireAssignmentCourseId(row);
}

export async function getLessonCourseId(lessonId: string) {
  const row = await getActiveLessonWithCourse(db(), lessonId);
  return row.courseId as string;
}

export async function getSubmissionReviewCourseId(reviewId: string) {
  const [row] = await db()
    .select({ courseId: assignment.courseId })
    .from(submissionReview)
    .innerJoin(submission, eq(submission.id, submissionReview.submissionId))
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .where(eq(submissionReview.id, reviewId))
    .limit(1);
  if (!row) throw assignmentError('REVIEW_NOT_FOUND', '批改记录不存在');
  return requireAssignmentCourseId(row);
}

async function loadMediaAssetsByRefs(tx: any, refs: MediaAssetReference[]) {
  if (!refs.length) return [];
  return tx
    .select({
      id: mediaAsset.id,
      kind: mediaAsset.kind,
      status: mediaAsset.status,
      sizeBytes: mediaAsset.sizeBytes,
      ownerUserId: mediaAsset.ownerUserId,
      createdBy: mediaAsset.createdBy,
      mimeType: mediaAsset.mimeType,
      bucketClass: mediaAsset.bucketClass,
      sourceKey: mediaAsset.sourceKey,
      pendingExpiresAt: mediaAsset.pendingExpiresAt,
    })
    .from(mediaAsset)
    .where(
      and(
        inArray(
          mediaAsset.id,
          refs.map((ref) => ref.assetId)
        ),
        isNull(mediaAsset.deletedAt)
      )
    );
}

async function assertAssignmentMediaScope(
  tx: any,
  input: {
    assignmentId: string;
    actorId: string;
    assets: any[];
    now: Date;
  }
) {
  const ownedAssets = input.assets.filter(
    (asset) => asset.ownerUserId !== null
  );
  if (!ownedAssets.length) return [];

  for (const asset of ownedAssets) {
    if (
      asset.ownerUserId !== input.actorId ||
      asset.bucketClass !== 'private-business' ||
      !asset.sourceKey.startsWith(`assignment-media/${input.actorId}/`)
    ) {
      throw assignmentError(
        'ASSIGNMENT_MEDIA_FORBIDDEN',
        '媒体资产不属于当前作业上传范围'
      );
    }
  }

  const assetIds = ownedAssets.map((asset) => asset.id);
  const [sessions, boundRefs] = await Promise.all([
    tx
      .select({
        assetId: mediaUploadSession.assetId,
        status: mediaUploadSession.status,
        expiresAt: mediaUploadSession.expiresAt,
      })
      .from(mediaUploadSession)
      .where(
        and(
          inArray(mediaUploadSession.assetId, assetIds),
          eq(mediaUploadSession.actorId, input.actorId),
          eq(mediaUploadSession.scopeType, 'assignment'),
          eq(mediaUploadSession.scopeId, input.assignmentId)
        )
      ),
    tx
      .select({ assetId: assignmentVersionAttachment.assetId })
      .from(assignmentVersionAttachment)
      .innerJoin(
        assignmentVersion,
        eq(
          assignmentVersion.id,
          assignmentVersionAttachment.assignmentVersionId
        )
      )
      .where(
        and(
          eq(assignmentVersion.assignmentId, input.assignmentId),
          inArray(assignmentVersionAttachment.assetId, assetIds)
        )
      ),
  ]);
  const sessionByAssetId = new Map(
    sessions.map((session: any) => [session.assetId, session])
  );
  const boundAssetIds = new Set(
    boundRefs.map((reference: any) => reference.assetId)
  );
  const pendingAssetIds: string[] = [];

  for (const asset of ownedAssets) {
    if (boundAssetIds.has(asset.id)) continue;
    const session = sessionByAssetId.get(asset.id) as
      | { status: string; expiresAt: Date }
      | undefined;
    const pendingExpiresAt = asset.pendingExpiresAt
      ? new Date(asset.pendingExpiresAt)
      : null;
    if (
      !session ||
      session.status !== 'completed' ||
      session.expiresAt <= input.now ||
      !pendingExpiresAt ||
      pendingExpiresAt <= input.now
    ) {
      throw assignmentError(
        'ASSIGNMENT_MEDIA_NOT_READY',
        '媒体上传会话已失效或不属于当前作业'
      );
    }
    pendingAssetIds.push(asset.id);
  }
  return pendingAssetIds;
}

async function insertVersion(
  tx: any,
  input: {
    assignmentId: string;
    name: string;
    contentDoc: unknown;
    changeNote: string | null;
    createdBy: string;
    mediaRefs: MediaAssetReference[];
    pendingAssetIds?: string[];
    now?: Date;
  }
) {
  const [maxRow] = await tx
    .select({
      max: sql<number>`COALESCE(MAX(${assignmentVersion.versionNo}), 0)`,
    })
    .from(assignmentVersion)
    .where(eq(assignmentVersion.assignmentId, input.assignmentId));
  const versionNo = Number(maxRow?.max || 0) + 1;
  const versionId = getUuid();
  await tx.insert(assignmentVersion).values({
    id: versionId,
    assignmentId: input.assignmentId,
    versionNo,
    name: input.name,
    contentDoc: input.contentDoc,
    documentSchemaVersion: ASSIGNMENT_DOC_SCHEMA_VERSION,
    changeNote: input.changeNote,
    createdBy: input.createdBy,
  });
  for (const [index, ref] of input.mediaRefs.entries()) {
    await tx.insert(assignmentVersionAttachment).values({
      id: getUuid(),
      assignmentVersionId: versionId,
      assetId: ref.assetId,
      type: mediaKindForAssetNode(ref.nodeType),
      title: null,
      sortOrder: index,
    });
  }
  // Frozen spec §10/§14: binding clears the pending TTL so the asset is no
  // longer counted as "in flight" for the upload quota.
  const pendingAssetIds = input.pendingAssetIds || [];
  if (pendingAssetIds.length) {
    const claimedAt = input.now || new Date();
    const claimed = await tx
      .update(mediaAsset)
      .set({ pendingExpiresAt: null, updatedAt: claimedAt })
      .where(
        and(
          inArray(mediaAsset.id, pendingAssetIds),
          gt(mediaAsset.pendingExpiresAt, claimedAt),
          isNull(mediaAsset.deletedAt)
        )
      )
      .returning({ id: mediaAsset.id });
    if (claimed.length !== pendingAssetIds.length) {
      throw assignmentError(
        'ASSIGNMENT_MEDIA_NOT_READY',
        '媒体上传会话已失效，请重新上传'
      );
    }
  }
  return { versionId, versionNo };
}

async function getVersionAttachmentRows(tx: any, versionIds: string[]) {
  if (!versionIds.length) return [];
  return tx
    .select({
      id: assignmentVersionAttachment.id,
      assignmentVersionId: assignmentVersionAttachment.assignmentVersionId,
      assetId: assignmentVersionAttachment.assetId,
      type: assignmentVersionAttachment.type,
      title: assignmentVersionAttachment.title,
      sortOrder: assignmentVersionAttachment.sortOrder,
      assetStatus: mediaAsset.status,
      assetKind: mediaAsset.kind,
      assetMimeType: mediaAsset.mimeType,
      assetSizeBytes: mediaAsset.sizeBytes,
      assetOriginalName: mediaAsset.originalName,
    })
    .from(assignmentVersionAttachment)
    .innerJoin(
      mediaAsset,
      eq(mediaAsset.id, assignmentVersionAttachment.assetId)
    )
    .where(inArray(assignmentVersionAttachment.assignmentVersionId, versionIds))
    .orderBy(
      asc(assignmentVersionAttachment.sortOrder),
      asc(assignmentVersionAttachment.id)
    );
}

async function getAssignmentDetailTx(tx: any, assignmentId: string) {
  const row = await getActiveAssignment(tx, assignmentId);
  const versionIds = [row.currentVersionId, row.publishedVersionId].filter(
    (
      id: string | null,
      index: number,
      list: Array<string | null>
    ): id is string => Boolean(id) && list.indexOf(id) === index
  );
  const versions = versionIds.length
    ? await tx
        .select()
        .from(assignmentVersion)
        .where(inArray(assignmentVersion.id, versionIds))
    : [];
  const attachments = await getVersionAttachmentRows(tx, versionIds);
  const withAttachments = (versionId: string | null) => {
    if (!versionId) return null;
    const version = versions.find((item: any) => item.id === versionId);
    if (!version) return null;
    return {
      ...version,
      attachments: attachments.filter(
        (item: any) => item.assignmentVersionId === versionId
      ),
    };
  };
  const lessons = await tx
    .select({
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      sortOrder: lessonAssignment.sortOrder,
    })
    .from(lessonAssignment)
    .innerJoin(lesson, eq(lesson.id, lessonAssignment.lessonId))
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(
      and(
        eq(lessonAssignment.assignmentId, assignmentId),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt)
      )
    )
    .orderBy(asc(lessonAssignment.sortOrder), asc(lesson.id));
  return {
    ...row,
    currentVersion: withAttachments(row.currentVersionId),
    publishedVersion: withAttachments(row.publishedVersionId),
    lessons,
  };
}

export async function getAssignmentDetail(assignmentId: string) {
  return db().transaction(async (tx: any) =>
    getAssignmentDetailTx(tx, assignmentId)
  );
}

export async function listCourseAssignments(
  courseId: string,
  options: { page: number; pageSize: number }
) {
  await getActiveCourseOrThrow(db(), courseId);
  const where = and(
    eq(assignment.courseId, courseId),
    isNull(assignment.deletedAt)
  );
  const [totalResult] = await db()
    .select({ count: count() })
    .from(assignment)
    .where(where);
  const lessonCountSql = sql<number>`(SELECT COUNT(*) FROM ${lessonAssignment} la INNER JOIN ${lesson} l ON l.id = la.lesson_id WHERE la.assignment_id = ${assignment.id} AND l.deleted_at IS NULL)`;
  const items = await db()
    .select({
      id: assignment.id,
      courseId: assignment.courseId,
      legacyName: assignment.name,
      currentVersionId: assignment.currentVersionId,
      publishedVersionId: assignment.publishedVersionId,
      availableFrom: assignment.availableFrom,
      dueAt: assignment.dueAt,
      maxAttempts: assignment.maxAttempts,
      createdBy: assignment.createdBy,
      createdAt: assignment.createdAt,
      updatedAt: assignment.updatedAt,
      currentName: assignmentVersion.name,
      currentVersionNo: assignmentVersion.versionNo,
      lessonCount: lessonCountSql,
    })
    .from(assignment)
    .leftJoin(
      assignmentVersion,
      eq(assignmentVersion.id, assignment.currentVersionId)
    )
    .where(where)
    .orderBy(desc(assignment.createdAt), asc(assignment.id))
    .limit(options.pageSize)
    .offset((options.page - 1) * options.pageSize);
  return {
    items: items.map((item: any) => ({
      id: item.id,
      courseId: item.courseId,
      name: item.currentName ?? item.legacyName,
      currentVersionId: item.currentVersionId,
      currentVersionNo: item.currentVersionNo,
      publishedVersionId: item.publishedVersionId,
      isPublished: Boolean(item.publishedVersionId),
      hasUnpublishedChanges:
        Boolean(item.currentVersionId) &&
        item.currentVersionId !== item.publishedVersionId,
      availableFrom: item.availableFrom,
      dueAt: item.dueAt,
      maxAttempts: item.maxAttempts,
      lessonCount: Number(item.lessonCount || 0),
      createdBy: item.createdBy,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })),
    total: Number(totalResult?.count || 0),
  };
}

export async function createAssignment(input: {
  courseId: string;
  name: unknown;
  contentDoc: unknown;
  availableFrom?: unknown;
  dueAt?: unknown;
  maxAttempts?: unknown;
  changeNote?: string | null;
  createdBy: string;
  auditContext?: AssignmentAuditContext;
}) {
  const name = assertAssignmentName(input.name);
  const contentDoc = assertAssignmentContentDoc(input.contentDoc);
  const mediaRefs = extractAssetReferences(contentDoc);
  const schedule = normalizeScheduleInput(input);
  assertScheduleWindow(schedule.availableFrom ?? null, schedule.dueAt ?? null);

  return db().transaction(async (tx: any) => {
    await getActiveCourseOrThrow(tx, input.courseId);
    const assets = await loadMediaAssetsByRefs(tx, mediaRefs);
    assertMediaReferences({
      refs: mediaRefs,
      assets,
      actorId: input.createdBy,
      requireReady: true,
    });

    const assignmentId = getUuid();
    await tx.insert(assignment).values({
      id: assignmentId,
      courseId: input.courseId,
      // Legacy mirror columns stay empty until first publish; name needs a seed.
      name,
      contentHtml: '',
      contentText: '',
      availableFrom: schedule.availableFrom ?? null,
      dueAt: schedule.dueAt ?? null,
      maxAttempts: schedule.maxAttempts ?? null,
      createdBy: input.createdBy,
    });
    const { versionId, versionNo } = await insertVersion(tx, {
      assignmentId,
      name,
      contentDoc,
      changeNote: input.changeNote?.trim() || null,
      createdBy: input.createdBy,
      mediaRefs,
    });
    await tx
      .update(assignment)
      .set({ currentVersionId: versionId })
      .where(eq(assignment.id, assignmentId));

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.createdBy,
      action: 'assignment.create',
      resourceType: 'assignment',
      resourceId: assignmentId,
      beforeJson: null,
      afterJson: JSON.stringify({
        courseId: input.courseId,
        versionId,
        versionNo,
        mediaRefCount: mediaRefs.length,
      }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });
    return getAssignmentDetailTx(tx, assignmentId);
  });
}

export async function updateAssignment(input: {
  assignmentId: string;
  name?: unknown;
  contentDoc?: unknown;
  changeNote?: string | null;
  expectedCurrentVersionId?: unknown;
  availableFrom?: unknown;
  dueAt?: unknown;
  maxAttempts?: unknown;
  actorId: string;
  auditContext?: AssignmentAuditContext;
}) {
  const contentChanged =
    input.name !== undefined || input.contentDoc !== undefined;
  const schedule = normalizeScheduleInput(input);
  const scheduleChanged = Object.keys(schedule).length > 0;

  return db().transaction(async (tx: any) => {
    const row = await getActiveAssignment(tx, input.assignmentId);
    const before = {
      currentVersionId: row.currentVersionId,
      availableFrom: row.availableFrom,
      dueAt: row.dueAt,
      maxAttempts: row.maxAttempts,
    };

    let newVersionId = row.currentVersionId;
    if (contentChanged) {
      // Spec §5: optimistic concurrency on the current version pointer.
      if (
        typeof input.expectedCurrentVersionId !== 'string' ||
        input.expectedCurrentVersionId !== row.currentVersionId
      ) {
        throw assignmentError(
          'VERSION_CONFLICT',
          '作业已被其他操作修改，请刷新后重试'
        );
      }
      const [currentVersion] = await tx
        .select()
        .from(assignmentVersion)
        .where(eq(assignmentVersion.id, row.currentVersionId))
        .limit(1);
      if (!currentVersion) {
        throw assignmentError('ASSIGNMENT_VERSION_NOT_FOUND', '作业版本不存在');
      }
      const name =
        input.name === undefined
          ? currentVersion.name
          : assertAssignmentName(input.name);
      const contentDoc =
        input.contentDoc === undefined
          ? currentVersion.contentDoc
          : assertAssignmentContentDoc(input.contentDoc);
      const mediaRefs = extractAssetReferences(contentDoc);
      const assets = await loadMediaAssetsByRefs(tx, mediaRefs);
      assertMediaReferences({
        refs: mediaRefs,
        assets,
        actorId: input.actorId,
        requireReady: true,
      });
      const now = new Date();
      const pendingAssetIds = await assertAssignmentMediaScope(tx, {
        assignmentId: input.assignmentId,
        actorId: input.actorId,
        assets,
        now,
      });
      const created = await insertVersion(tx, {
        assignmentId: input.assignmentId,
        name,
        contentDoc,
        changeNote: input.changeNote?.trim() || null,
        createdBy: input.actorId,
        mediaRefs,
        pendingAssetIds,
        now,
      });
      newVersionId = created.versionId;
      await tx
        .update(assignment)
        .set({ currentVersionId: newVersionId })
        .where(eq(assignment.id, input.assignmentId));
    }

    if (scheduleChanged) {
      const availableFrom =
        schedule.availableFrom === undefined
          ? row.availableFrom
          : schedule.availableFrom;
      const dueAt = schedule.dueAt === undefined ? row.dueAt : schedule.dueAt;
      assertScheduleWindow(availableFrom, dueAt);
      await tx
        .update(assignment)
        .set({
          ...(schedule.availableFrom === undefined
            ? {}
            : { availableFrom: schedule.availableFrom }),
          ...(schedule.dueAt === undefined ? {} : { dueAt: schedule.dueAt }),
          ...(schedule.maxAttempts === undefined
            ? {}
            : { maxAttempts: schedule.maxAttempts }),
        })
        .where(eq(assignment.id, input.assignmentId));
    }

    if (contentChanged || scheduleChanged) {
      await tx.insert(auditLog).values({
        id: getUuid(),
        actorId: input.actorId,
        action: 'assignment.update',
        resourceType: 'assignment',
        resourceId: input.assignmentId,
        beforeJson: JSON.stringify(before),
        afterJson: JSON.stringify({
          currentVersionId: newVersionId,
          availableFrom:
            schedule.availableFrom === undefined
              ? row.availableFrom
              : schedule.availableFrom,
          dueAt: schedule.dueAt === undefined ? row.dueAt : schedule.dueAt,
          maxAttempts:
            schedule.maxAttempts === undefined
              ? row.maxAttempts
              : schedule.maxAttempts,
        }),
        ip: input.auditContext?.ip || null,
        userAgent: input.auditContext?.userAgent || null,
      });
    }
    return getAssignmentDetailTx(tx, input.assignmentId);
  });
}

export async function publishAssignment(input: {
  assignmentId: string;
  expectedCurrentVersionId?: unknown;
  actorId: string;
  auditContext?: AssignmentAuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const row = await getActiveAssignment(tx, input.assignmentId);
    if (
      input.expectedCurrentVersionId !== undefined &&
      input.expectedCurrentVersionId !== row.currentVersionId
    ) {
      throw assignmentError(
        'VERSION_CONFLICT',
        '作业已被其他操作修改，请刷新后重试'
      );
    }
    if (!row.currentVersionId) {
      throw assignmentError(
        'ASSIGNMENT_PUBLISH_BLOCKED',
        '作业没有可发布的版本'
      );
    }
    const [version] = await tx
      .select()
      .from(assignmentVersion)
      .where(eq(assignmentVersion.id, row.currentVersionId))
      .limit(1);
    if (!version) {
      throw assignmentError('ASSIGNMENT_VERSION_NOT_FOUND', '作业版本不存在');
    }
    const contentText = serializeDocToText(version.contentDoc);
    if (!contentText) {
      throw assignmentError(
        'ASSIGNMENT_PUBLISH_BLOCKED',
        '作业正文为空，无法发布'
      );
    }
    const [bindingCount] = await tx
      .select({ count: count() })
      .from(lessonAssignment)
      .innerJoin(lesson, eq(lesson.id, lessonAssignment.lessonId))
      .where(
        and(
          eq(lessonAssignment.assignmentId, input.assignmentId),
          isNull(lesson.deletedAt)
        )
      );
    if (Number(bindingCount?.count || 0) < 1) {
      throw assignmentError(
        'ASSIGNMENT_PUBLISH_BLOCKED',
        '发布前必须关联至少一个有效小节'
      );
    }
    const mediaRefs = extractAssetReferences(version.contentDoc);
    const assets = await loadMediaAssetsByRefs(tx, mediaRefs);
    assertMediaReferences({
      refs: mediaRefs,
      assets,
      actorId: input.actorId,
      requireReady: true,
    });
    await assertAssignmentMediaScope(tx, {
      assignmentId: input.assignmentId,
      actorId: input.actorId,
      assets,
      now: new Date(),
    });

    await tx
      .update(assignment)
      .set({
        publishedVersionId: version.id,
        // Legacy mirror columns for consumers that have not adopted versions.
        name: version.name,
        contentHtml: serializeDocToHtml(version.contentDoc),
        contentText,
      })
      .where(eq(assignment.id, input.assignmentId));

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.actorId,
      action: 'assignment.publish',
      resourceType: 'assignment',
      resourceId: input.assignmentId,
      beforeJson: JSON.stringify({
        publishedVersionId: row.publishedVersionId,
      }),
      afterJson: JSON.stringify({
        publishedVersionId: version.id,
        versionNo: version.versionNo,
      }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });
    return getAssignmentDetailTx(tx, input.assignmentId);
  });
}

export async function restoreAssignmentVersion(input: {
  assignmentId: string;
  versionId: string;
  actorId: string;
  auditContext?: AssignmentAuditContext;
}) {
  return db().transaction(async (tx: any) => {
    await getActiveAssignment(tx, input.assignmentId);
    const [source] = await tx
      .select()
      .from(assignmentVersion)
      .where(
        and(
          eq(assignmentVersion.id, input.versionId),
          eq(assignmentVersion.assignmentId, input.assignmentId)
        )
      )
      .limit(1);
    if (!source) {
      throw assignmentError('ASSIGNMENT_VERSION_NOT_FOUND', '作业版本不存在');
    }
    // Spec §3: restoring copies the old version; pointers never move backwards.
    const mediaRefs = extractAssetReferences(source.contentDoc);
    const assets = await loadMediaAssetsByRefs(tx, mediaRefs);
    assertMediaReferences({
      refs: mediaRefs,
      assets,
      actorId: input.actorId,
      requireReady: true,
    });
    await assertAssignmentMediaScope(tx, {
      assignmentId: input.assignmentId,
      actorId: input.actorId,
      assets,
      now: new Date(),
    });
    const created = await insertVersion(tx, {
      assignmentId: input.assignmentId,
      name: source.name,
      contentDoc: source.contentDoc,
      changeNote: `恢复自版本 ${source.versionNo}`,
      createdBy: input.actorId,
      mediaRefs,
    });
    await tx
      .update(assignment)
      .set({ currentVersionId: created.versionId })
      .where(eq(assignment.id, input.assignmentId));

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.actorId,
      action: 'assignment.version.restore',
      resourceType: 'assignment',
      resourceId: input.assignmentId,
      beforeJson: JSON.stringify({ sourceVersionId: source.id }),
      afterJson: JSON.stringify({
        versionId: created.versionId,
        versionNo: created.versionNo,
      }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });
    return getAssignmentDetailTx(tx, input.assignmentId);
  });
}

/**
 * Frozen spec §15: read a single immutable Assignment Version (with media
 * info) for the read-only "view original assignment" page.
 */
export async function getAssignmentVersionDetail(input: {
  assignmentId: string;
  versionId: string;
}) {
  return db().transaction(async (tx: any) => {
    const row = await getActiveAssignment(tx, input.assignmentId);
    const [version] = await tx
      .select()
      .from(assignmentVersion)
      .where(
        and(
          eq(assignmentVersion.id, input.versionId),
          eq(assignmentVersion.assignmentId, input.assignmentId)
        )
      )
      .limit(1);
    if (!version) {
      throw assignmentError('ASSIGNMENT_VERSION_NOT_FOUND', '作业版本不存在');
    }
    const attachments = await getVersionAttachmentRows(tx, [version.id]);
    return {
      ...version,
      attachments,
      isCurrent: version.id === row.currentVersionId,
    };
  });
}

export async function listAssignmentVersions(
  assignmentId: string,
  options: { page: number; pageSize: number }
) {
  const row = await getActiveAssignment(db(), assignmentId);
  const [totalResult] = await db()
    .select({ count: count() })
    .from(assignmentVersion)
    .where(eq(assignmentVersion.assignmentId, assignmentId));
  const attachmentCountSql = sql<number>`(SELECT COUNT(*) FROM ${assignmentVersionAttachment} ava WHERE ava.assignment_version_id = ${assignmentVersion.id})`;
  const items = await db()
    .select({
      id: assignmentVersion.id,
      versionNo: assignmentVersion.versionNo,
      name: assignmentVersion.name,
      changeNote: assignmentVersion.changeNote,
      createdBy: assignmentVersion.createdBy,
      createdByName: user.name,
      createdAt: assignmentVersion.createdAt,
      attachmentCount: attachmentCountSql,
    })
    .from(assignmentVersion)
    .leftJoin(user, eq(user.id, assignmentVersion.createdBy))
    .where(eq(assignmentVersion.assignmentId, assignmentId))
    .orderBy(desc(assignmentVersion.versionNo))
    .limit(options.pageSize)
    .offset((options.page - 1) * options.pageSize);
  return {
    items: items.map((item: any) => ({
      ...item,
      attachmentCount: Number(item.attachmentCount || 0),
      isCurrent: item.id === row.currentVersionId,
      isPublished: item.id === row.publishedVersionId,
    })),
    total: Number(totalResult?.count || 0),
  };
}

export async function softDeleteAssignment(input: {
  assignmentId: string;
  actorId: string;
  auditContext?: AssignmentAuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const row = await getActiveAssignment(tx, input.assignmentId);
    const [binding] = await tx
      .select({ lessonId: lessonAssignment.lessonId })
      .from(lessonAssignment)
      .innerJoin(lesson, eq(lesson.id, lessonAssignment.lessonId))
      .where(
        and(
          eq(lessonAssignment.assignmentId, input.assignmentId),
          isNull(lesson.deletedAt)
        )
      )
      .limit(1);
    const [legacyBinding] = await tx
      .select({ id: lesson.id })
      .from(lesson)
      .where(
        and(
          eq(lesson.assignmentId, input.assignmentId),
          isNull(lesson.deletedAt)
        )
      )
      .limit(1);
    if (binding || legacyBinding) {
      throw assignmentError('ASSIGNMENT_IN_USE', '作业已绑定到有效小节');
    }
    // assignment-media-lifecycle-fix-v1 §4.2：级联释放“无提交历史版本”的附件引用，
    // 使仅被版本引用的媒体可回收；有提交历史的版本保留附件行（学员历史题目图片可用）。
    const versionRows = await tx
      .select({ id: assignmentVersion.id })
      .from(assignmentVersion)
      .where(eq(assignmentVersion.assignmentId, input.assignmentId));
    const versionIds = versionRows.map((version: any) => version.id);
    let releasedMediaCount = 0;
    if (versionIds.length) {
      const submittedVersionRows = await tx
        .selectDistinct({ assignmentVersionId: submission.assignmentVersionId })
        .from(submission)
        .where(inArray(submission.assignmentVersionId, versionIds));
      const retainedVersionIds = new Set(
        submittedVersionRows.map((version: any) => version.assignmentVersionId)
      );
      const releaseVersionIds = versionIds.filter(
        (versionId: string) => !retainedVersionIds.has(versionId)
      );
      if (releaseVersionIds.length) {
        const released = await tx
          .delete(assignmentVersionAttachment)
          .where(
            inArray(
              assignmentVersionAttachment.assignmentVersionId,
              releaseVersionIds
            )
          )
          .returning({ id: assignmentVersionAttachment.id });
        releasedMediaCount = released.length;
      }
    }
    const [updated] = await tx
      .update(assignment)
      .set({ deletedAt: new Date() })
      .where(
        and(eq(assignment.id, input.assignmentId), isNull(assignment.deletedAt))
      )
      .returning();
    if (!updated) throw assignmentError('ASSIGNMENT_NOT_FOUND', '作业不存在');

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.actorId,
      action: 'assignment.delete',
      resourceType: 'assignment',
      resourceId: input.assignmentId,
      beforeJson: JSON.stringify({ deletedAt: null }),
      afterJson: JSON.stringify({
        deletedAt: updated.deletedAt,
        releasedMediaCount,
      }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });
    return updated;
  });
}

export async function listLessonAssignmentIds(lessonId: string) {
  const target = await getActiveLessonWithCourse(db(), lessonId);
  const rows = await db()
    .select({ assignmentId: lessonAssignment.assignmentId })
    .from(lessonAssignment)
    .innerJoin(assignment, eq(assignment.id, lessonAssignment.assignmentId))
    .where(
      and(eq(lessonAssignment.lessonId, lessonId), isNull(assignment.deletedAt))
    )
    .orderBy(
      asc(lessonAssignment.sortOrder),
      asc(lessonAssignment.assignmentId)
    );
  return {
    lessonId,
    assignmentIds: rows.map((row: any) => row.assignmentId),
    updatedAt: target.updatedAt.toISOString(),
  };
}

export async function updateLessonAssignments(input: {
  lessonId: string;
  assignmentIds: unknown;
  expectedUpdatedAt: unknown;
  actorId: string;
  auditContext?: AssignmentAuditContext;
}) {
  if (
    !Array.isArray(input.assignmentIds) ||
    input.assignmentIds.some((id) => typeof id !== 'string' || !id.trim()) ||
    new Set(input.assignmentIds).size !== input.assignmentIds.length
  ) {
    throw assignmentError('LESSON_ASSIGNMENT_INVALID', '作业绑定列表无效');
  }
  const assignmentIds = input.assignmentIds as string[];
  if (
    typeof input.expectedUpdatedAt !== 'string' ||
    Number.isNaN(new Date(input.expectedUpdatedAt).valueOf())
  ) {
    throw assignmentError(
      'VALIDATION_ERROR',
      'expectedUpdatedAt 必须是有效的时间版本'
    );
  }
  const expectedUpdatedAt = new Date(input.expectedUpdatedAt);

  return db().transaction(async (tx: any) => {
    const target = await getActiveLessonWithCourse(tx, input.lessonId);
    if (assignmentIds.length) {
      const rows = await tx
        .select({ id: assignment.id, courseId: assignment.courseId })
        .from(assignment)
        .where(
          and(
            inArray(assignment.id, assignmentIds),
            isNull(assignment.deletedAt)
          )
        );
      if (rows.length !== assignmentIds.length) {
        throw assignmentError(
          'LESSON_ASSIGNMENT_INVALID',
          '作业不存在或已删除'
        );
      }
      for (const row of rows) {
        if (requireAssignmentCourseId(row) !== target.courseId) {
          throw assignmentError(
            'LESSON_ASSIGNMENT_INVALID',
            '作业与小节不属于同一课程'
          );
        }
      }
    }

    const now = new Date();
    // postgres now()/defaultNow() 存微秒精度，而 JS Date 经 toISOString() 往返只有
    // 毫秒；比较前把库内值归一化到毫秒，否则新建小节（defaultNow）后绑定必 409。
    // 注意：sql 模板内不能直接插值 Date（drizzle postgres-js 会原样透传导致
    // “Received an instance of Date”），必须先 toISOString() 成字符串。
    const updatedAtMatchesExpected =
      envConfigs.database_provider === 'postgres' ||
      envConfigs.database_provider === 'postgresql'
        ? sql`date_trunc('milliseconds', ${lesson.updatedAt}) = ${expectedUpdatedAt.toISOString()}`
        : eq(lesson.updatedAt, expectedUpdatedAt);
    const [claimed] = await tx
      .update(lesson)
      .set({ updatedAt: now })
      .where(
        and(
          eq(lesson.id, input.lessonId),
          updatedAtMatchesExpected,
          isNull(lesson.deletedAt)
        )
      )
      .returning({ id: lesson.id });
    if (!claimed) {
      throw assignmentError(
        'VERSION_CONFLICT',
        '小节作业绑定已被其他操作修改，请刷新后重试'
      );
    }

    const before = await tx
      .select({ assignmentId: lessonAssignment.assignmentId })
      .from(lessonAssignment)
      .where(eq(lessonAssignment.lessonId, input.lessonId))
      .orderBy(asc(lessonAssignment.sortOrder));
    await tx
      .delete(lessonAssignment)
      .where(eq(lessonAssignment.lessonId, input.lessonId));
    for (const [index, assignmentId] of assignmentIds.entries()) {
      await tx.insert(lessonAssignment).values({
        lessonId: input.lessonId,
        assignmentId,
        sortOrder: index,
        createdBy: input.actorId,
      });
    }

    // Expand-and-contract: keep the legacy 1:1 column consistent for readers
    // that still rely on lesson.assignment_id (learner flow not migrated yet).
    let legacyAssignmentId: string | null = assignmentIds[0] ?? null;
    if (legacyAssignmentId) {
      const [conflict] = await tx
        .select({ id: lesson.id })
        .from(lesson)
        .where(
          and(
            eq(lesson.assignmentId, legacyAssignmentId),
            isNull(lesson.deletedAt),
            sql`${lesson.id} <> ${input.lessonId}`
          )
        )
        .limit(1);
      if (conflict) legacyAssignmentId = null;
    }
    await tx
      .update(lesson)
      .set({ assignmentId: legacyAssignmentId, updatedAt: now })
      .where(eq(lesson.id, input.lessonId));

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.actorId,
      action: 'lesson.assignments.update',
      resourceType: 'lesson',
      resourceId: input.lessonId,
      beforeJson: JSON.stringify({
        assignmentIds: before.map((item: any) => item.assignmentId),
        legacyAssignmentId: target.legacyAssignmentId,
      }),
      afterJson: JSON.stringify({ assignmentIds, legacyAssignmentId }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });
    return {
      lessonId: input.lessonId,
      assignmentIds,
      legacyAssignmentId,
      updatedAt: now.toISOString(),
    };
  });
}

const GRADING_STATUS_FILTERS = new Set([
  'pending',
  'reviewed',
  'late',
  'superseded',
]);

/**
 * Grading queue (spec §7): status is derived from facts, never stored.
 * The latest submission per learner is pending until an active review exists;
 * older unreviewed submissions are superseded.
 */
export async function listAssignmentSubmissionsForGrading(
  assignmentId: string,
  options: { page: number; pageSize: number; status?: string }
) {
  if (
    options.status !== undefined &&
    !GRADING_STATUS_FILTERS.has(options.status)
  ) {
    throw assignmentError('VALIDATION_ERROR', '队列筛选状态无效');
  }
  await getActiveAssignment(db(), assignmentId);

  const reviewedSql = sql`EXISTS (SELECT 1 FROM ${submissionReview} sr WHERE sr.submission_id = ${submission.id} AND sr.invalidated_at IS NULL)`;
  const latestSql = sql`NOT EXISTS (SELECT 1 FROM ${submission} s2 WHERE s2.assignment_id = ${submission.assignmentId} AND s2.user_id = ${submission.userId} AND s2.attempt_no > ${submission.attemptNo})`;

  const conditions = [eq(submission.assignmentId, assignmentId)];
  if (options.status === 'pending') {
    conditions.push(sql`(${latestSql}) AND NOT (${reviewedSql})`);
  } else if (options.status === 'reviewed') {
    conditions.push(sql`(${reviewedSql})`);
  } else if (options.status === 'superseded') {
    conditions.push(sql`NOT (${latestSql}) AND NOT (${reviewedSql})`);
  } else if (options.status === 'late') {
    conditions.push(eq(submission.isLate, true));
  }
  const where = and(...conditions);

  const [totalResult] = await db()
    .select({ count: count() })
    .from(submission)
    .where(where);
  const items = await db()
    .select({
      id: submission.id,
      assignmentId: submission.assignmentId,
      assignmentVersionId: submission.assignmentVersionId,
      userId: submission.userId,
      userName: user.name,
      userEmail: user.email,
      attemptNo: submission.attemptNo,
      isLate: submission.isLate,
      submittedAt: submission.submittedAt,
      contentHtml: submission.contentHtml,
      isReviewed: sql<boolean>`${reviewedSql}`,
      isLatest: sql<boolean>`${latestSql}`,
    })
    .from(submission)
    .innerJoin(user, eq(user.id, submission.userId))
    .where(where)
    .orderBy(
      sql`CASE WHEN ${reviewedSql} THEN 1 ELSE 0 END`,
      asc(submission.submittedAt),
      asc(submission.id)
    )
    .limit(options.pageSize)
    .offset((options.page - 1) * options.pageSize);

  const submissionIds = items.map((item: any) => item.id);
  const attachmentsBySubmission = new Map<string, any[]>();
  if (submissionIds.length) {
    const attachmentRows = await db()
      .select()
      .from(submissionAttachment)
      .where(inArray(submissionAttachment.submissionId, submissionIds))
      .orderBy(
        asc(submissionAttachment.createdAt),
        asc(submissionAttachment.id)
      );
    for (const row of attachmentRows as any[]) {
      const list = attachmentsBySubmission.get(row.submissionId) || [];
      list.push(row);
      attachmentsBySubmission.set(row.submissionId, list);
    }
  }

  return {
    items: items.map((item: any) => {
      const reviewed = Boolean(item.isReviewed);
      const latest = Boolean(item.isLatest);
      return {
        id: item.id,
        assignmentId: item.assignmentId,
        assignmentVersionId: item.assignmentVersionId,
        userId: item.userId,
        userName: item.userName,
        userEmail: item.userEmail,
        attemptNo: item.attemptNo,
        isLate: Boolean(item.isLate),
        submittedAt: item.submittedAt,
        contentHtml: item.contentHtml,
        attachments: attachmentsBySubmission.get(item.id) || [],
        status: reviewed ? 'reviewed' : latest ? 'pending' : 'superseded',
      };
    }),
    total: Number(totalResult?.count || 0),
  };
}

/**
 * Frozen spec §16: unified cross-course pending-review queue. Status is
 * derived from facts (latest submission per learner+assignment AND no active
 * review) — the same condition used by the dashboard count. Admins see all
 * courses; teachers are scoped to their course_teacher rows.
 */
export async function listGradingQueue(input: {
  courseIds: string[];
  isAdmin: boolean;
  options: {
    page: number;
    pageSize: number;
    status?: string;
    courseId?: string;
  };
}) {
  if (
    input.options.status !== undefined &&
    !GRADING_STATUS_FILTERS.has(input.options.status)
  ) {
    throw assignmentError('VALIDATION_ERROR', '队列筛选状态无效');
  }
  const reviewedSql = sql`EXISTS (SELECT 1 FROM ${submissionReview} sr WHERE sr.submission_id = ${submission.id} AND sr.invalidated_at IS NULL)`;
  const latestSql = sql`NOT EXISTS (SELECT 1 FROM ${submission} s2 WHERE s2.assignment_id = ${submission.assignmentId} AND s2.user_id = ${submission.userId} AND s2.attempt_no > ${submission.attemptNo})`;

  const conditions: SQL[] = [isNull(course.deletedAt)];
  if (!input.isAdmin) {
    if (input.courseIds.length === 0) {
      conditions.push(sql`1 = 0`);
    } else {
      conditions.push(inArray(assignment.courseId, input.courseIds));
    }
  }
  if (input.options.courseId) {
    conditions.push(eq(course.id, input.options.courseId));
  }
  if (input.options.status === 'pending') {
    conditions.push(sql`(${latestSql}) AND NOT (${reviewedSql})`);
  } else if (input.options.status === 'reviewed') {
    conditions.push(sql`(${reviewedSql})`);
  } else if (input.options.status === 'superseded') {
    conditions.push(sql`NOT (${latestSql}) AND NOT (${reviewedSql})`);
  } else if (input.options.status === 'late') {
    conditions.push(eq(submission.isLate, true));
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [totalResult] = await db()
    .select({ count: count() })
    .from(submission)
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .innerJoin(course, eq(course.id, assignment.courseId))
    .where(where);
  const items = await db()
    .select({
      id: submission.id,
      assignmentId: submission.assignmentId,
      assignmentName: assignmentVersion.name,
      assignmentVersionId: submission.assignmentVersionId,
      courseId: assignment.courseId,
      courseTitle: course.title,
      userId: submission.userId,
      userName: user.name,
      userEmail: user.email,
      attemptNo: submission.attemptNo,
      isLate: submission.isLate,
      submittedAt: submission.submittedAt,
      isReviewed: sql<boolean>`${reviewedSql}`,
      isLatest: sql<boolean>`${latestSql}`,
    })
    .from(submission)
    .innerJoin(assignment, eq(assignment.id, submission.assignmentId))
    .innerJoin(course, eq(course.id, assignment.courseId))
    .innerJoin(
      assignmentVersion,
      eq(assignmentVersion.id, submission.assignmentVersionId)
    )
    .innerJoin(user, eq(user.id, submission.userId))
    .where(where)
    .orderBy(
      sql`CASE WHEN ${reviewedSql} THEN 1 ELSE 0 END`,
      asc(submission.submittedAt),
      asc(submission.id)
    )
    .limit(input.options.pageSize)
    .offset((input.options.page - 1) * input.options.pageSize);

  return {
    items: items.map((item: any) => {
      const reviewed = Boolean(item.isReviewed);
      const latest = Boolean(item.isLatest);
      return {
        id: item.id,
        assignmentId: item.assignmentId,
        assignmentName: item.assignmentName,
        assignmentVersionId: item.assignmentVersionId,
        courseId: item.courseId,
        courseTitle: item.courseTitle,
        userId: item.userId,
        userName: item.userName,
        userEmail: item.userEmail,
        attemptNo: item.attemptNo,
        isLate: Boolean(item.isLate),
        submittedAt: item.submittedAt,
        status: reviewed ? 'reviewed' : latest ? 'pending' : 'superseded',
      };
    }),
    total: Number(totalResult?.count || 0),
  };
}

export async function invalidateSubmissionReview(input: {
  reviewId: string;
  reason: unknown;
  actorId: string;
  actorIsAdmin: boolean;
  auditContext?: AssignmentAuditContext;
}) {
  const reason = assertInvalidationReason(input.reason);

  return db().transaction(async (tx: any) => {
    const [review] = await tx
      .select()
      .from(submissionReview)
      .where(eq(submissionReview.id, input.reviewId))
      .limit(1);
    if (!review) {
      throw assignmentError('REVIEW_NOT_FOUND', '批改记录不存在');
    }
    if (review.invalidatedAt) {
      throw assignmentError('REVIEW_ALREADY_INVALIDATED', '批改记录已撤回');
    }
    // Spec §7: only the original reviewer or an admin may invalidate; the
    // route layer already enforced current course binding for teachers.
    if (!input.actorIsAdmin && review.reviewerId !== input.actorId) {
      throw assignmentError('FORBIDDEN', '只有原批改教师或管理员可以撤回批改');
    }

    const [updated] = await tx
      .update(submissionReview)
      .set({
        invalidatedAt: new Date(),
        invalidatedBy: input.actorId,
        invalidationReason: reason,
      })
      .where(
        and(
          eq(submissionReview.id, input.reviewId),
          isNull(submissionReview.invalidatedAt)
        )
      )
      .returning();
    if (!updated) {
      throw assignmentError('REVIEW_ALREADY_INVALIDATED', '批改记录已撤回');
    }

    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId: input.actorId,
      action: 'submission.review.invalidate',
      resourceType: 'submission_review',
      resourceId: input.reviewId,
      beforeJson: JSON.stringify({ invalidatedAt: null }),
      afterJson: JSON.stringify({
        invalidatedBy: input.actorId,
        reason,
      }),
      ip: input.auditContext?.ip || null,
      userAgent: input.auditContext?.userAgent || null,
    });
    return updated;
  });
}
