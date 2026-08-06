import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ensureAssignmentFixture } from './edge-assignment-fixture.mjs';

test('assignment media upload binds three media kinds and enforces access boundaries', async (t) => {
  if (
    !process.env.DATABASE_URL ||
    !process.env.R2_PRIVATE_BUCKET ||
    !process.env.R2_PRIVATE_ENDPOINT ||
    !process.env.R2_PRIVATE_ACCESS_KEY ||
    !process.env.R2_PRIVATE_SECRET_KEY
  ) {
    t.skip('Requires PostgreSQL and private MinIO-compatible storage');
    return;
  }

  const { db } = await import('../../src/core/db/index.ts');
  const schema = await import('../../src/config/db/schema.ts');
  const { and, eq, inArray } = await import('drizzle-orm');
  const { getUuid } = await import('../../src/lib/hash.ts');
  const {
    cancelAssignmentVideoUpload,
    confirmAssignmentVideoUpload,
    createAssignmentNonVideoUpload,
    ASSIGNMENT_MEDIA_PENDING_TTL_MS,
  } = await import('../../src/modules/media/assignment-upload.ts');
  const {
    createSubmission,
    getLearnerAssignmentSummary,
    listSubmissionsForLearner,
  } = await import('../../src/modules/submissions/service.ts');
  const { issueAdminAssignmentMediaAccess, issueLearnerAssignmentMediaAccess } =
    await import('../../src/modules/media/assignment-access.ts');
  const {
    issueAdminAttachmentDownloadToken,
    issueLearnerAssignmentAttachmentAccess,
    issueLearnerAttachmentDownloadToken,
  } = await import('../../src/modules/media/download-service.ts');
  const { assignmentMediaObjectKey } =
    await import('../../src/modules/media/keys.ts');
  const { r2ObjectStore } = await import('../../src/modules/media/r2.ts');

  const database = db();
  process.env.AUTH_SECRET ||= 'edge-submission-media-test-secret-32-bytes';
  const fixture = await ensureAssignmentFixture();
  const { learnerId, teacherBId, courseAId, courseBId, assignmentAId } =
    fixture;
  const assignmentSummary = await getLearnerAssignmentSummary({
    assignmentId: assignmentAId,
    userId: learnerId,
  });
  assert.ok(assignmentSummary.assignment.versionId);

  const existing = await database
    .select({ id: schema.submission.id })
    .from(schema.submission)
    .where(
      and(
        eq(schema.submission.assignmentId, assignmentAId),
        eq(schema.submission.userId, learnerId)
      )
    );
  const existingIds = existing.map((row) => row.id);
  if (existingIds.length) {
    await database
      .delete(schema.submissionAttachment)
      .where(inArray(schema.submissionAttachment.submissionId, existingIds));
    await database
      .delete(schema.submissionReview)
      .where(inArray(schema.submissionReview.submissionId, existingIds));
    await database
      .delete(schema.submission)
      .where(inArray(schema.submission.id, existingIds));
  }

  const tempDir = await mkdtemp(join(tmpdir(), 'submission-media-'));
  const assetIds = [];
  const objectKeys = [];
  let submissionId = null;
  let videoSessionId = null;
  let versionAttachmentId = null;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ASSIGNMENT_MEDIA_PENDING_TTL_MS);
  const clamav = { scan: async () => ({ status: 'clean' }) };

  async function parsedFile(name, mimeType, bytes) {
    const tempPath = join(tempDir, name);
    await writeFile(tempPath, bytes);
    return {
      file: {
        filename: name,
        mimeType,
        tempPath,
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    };
  }

  try {
    const image = await createAssignmentNonVideoUpload({
      actorId: learnerId,
      assignmentId: assignmentAId,
      parsed: await parsedFile(
        'answer.png',
        'image/png',
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      ),
      clamav,
    });
    const file = await createAssignmentNonVideoUpload({
      actorId: learnerId,
      assignmentId: assignmentAId,
      parsed: await parsedFile(
        'answer.pdf',
        'application/pdf',
        Buffer.from('%PDF-1.4\nsubmission attachment\n')
      ),
      clamav,
    });
    assetIds.push(image.asset.id, file.asset.id);

    const videoId = getUuid();
    const videoKey = assignmentMediaObjectKey(learnerId, videoId, 'mp4');
    const videoPath = join(tempDir, 'answer.mp4');
    const videoBytes = Buffer.from('test-video-object');
    await writeFile(videoPath, videoBytes);
    await r2ObjectStore.putObject({
      bucketClass: 'private-business',
      key: videoKey,
      filePath: videoPath,
      contentType: 'video/mp4',
    });
    await database.insert(schema.mediaAsset).values({
      id: videoId,
      kind: 'video',
      bucketClass: 'private-business',
      title: 'answer.mp4',
      sourceKey: videoKey,
      manifestKey: null,
      originalName: 'answer.mp4',
      mimeType: 'video/mp4',
      sha256: null,
      createdBy: learnerId,
      ownerUserId: learnerId,
      pendingExpiresAt: expiresAt,
      status: 'ready',
      errorCode: null,
      errorMessage: null,
      durationSeconds: 1,
      sizeBytes: videoBytes.length,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    videoSessionId = getUuid();
    await database.insert(schema.mediaUploadSession).values({
      id: videoSessionId,
      actorId: learnerId,
      kind: 'video',
      assetId: videoId,
      bucketClass: 'private-business',
      sourceKey: videoKey,
      originalName: 'answer.mp4',
      mimeType: 'video/mp4',
      declaredSizeBytes: videoBytes.length,
      status: 'completed',
      uploadId: null,
      scopeType: 'assignment',
      scopeId: assignmentAId,
      expiresAt,
      confirmedAt: now,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });
    assetIds.push(videoId);

    for (const operation of [
      () =>
        confirmAssignmentVideoUpload({
          sessionId: videoSessionId,
          actorId: learnerId,
          assignmentId: assignmentAId,
          expectedCourseId: courseBId,
        }),
      () =>
        cancelAssignmentVideoUpload({
          sessionId: videoSessionId,
          actorId: learnerId,
          assignmentId: assignmentAId,
          expectedCourseId: courseBId,
        }),
    ]) {
      await assert.rejects(
        operation,
        (error) => error?.code === 'ASSIGNMENT_NOT_FOUND'
      );
    }

    const assets = await database
      .select({
        id: schema.mediaAsset.id,
        sourceKey: schema.mediaAsset.sourceKey,
      })
      .from(schema.mediaAsset)
      .where(inArray(schema.mediaAsset.id, assetIds));
    objectKeys.push(...assets.map((asset) => asset.sourceKey));

    const contentDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'media submission' }],
        },
        { type: 'assetImage', attrs: { assetId: image.asset.id } },
        {
          type: 'assetFile',
          attrs: { assetId: file.asset.id, label: 'answer.pdf' },
        },
        { type: 'assetVideo', attrs: { assetId: videoId } },
      ],
    };
    const created = await createSubmission({
      assignmentId: assignmentAId,
      userId: learnerId,
      courseVersionId: assignmentSummary.courseVersionId,
      lessonId: assignmentSummary.lessonId,
      contentDoc,
      expectedAssignmentVersionId: assignmentSummary.assignment.versionId,
    });
    submissionId = created.id;

    const relations = await database
      .select({
        id: schema.submissionAttachment.id,
        assetId: schema.submissionAttachment.assetId,
      })
      .from(schema.submissionAttachment)
      .where(eq(schema.submissionAttachment.submissionId, submissionId));
    assert.deepEqual(
      new Set(relations.map((relation) => relation.assetId)),
      new Set(assetIds)
    );

    const history = await listSubmissionsForLearner({
      assignmentId: assignmentAId,
      userId: learnerId,
      page: 1,
      pageSize: 10,
    });
    const historical = history.items.find((item) => item.id === submissionId);
    assert.equal(historical?.attachments.length, 3);
    assert.doesNotMatch(JSON.stringify(historical), /sourceKey|secretKey/i);

    const fileRelation = relations.find(
      (relation) => relation.assetId === file.asset.id
    );
    assert.ok(fileRelation);
    const learnerDownload = await issueLearnerAttachmentDownloadToken(
      learnerId,
      fileRelation.id
    );
    assert.equal((await fetch(learnerDownload.downloadUrl)).status, 200);
    const adminDownload = await issueAdminAttachmentDownloadToken(
      fileRelation.id
    );
    assert.equal((await fetch(adminDownload.downloadUrl)).status, 200);
    await assert.rejects(
      () => issueLearnerAttachmentDownloadToken(teacherBId, fileRelation.id),
      (error) => error?.code === 'SUBMISSION_ATTACHMENT_NOT_OWNED'
    );

    for (const assetId of assetIds) {
      const learnerAccess = await issueLearnerAssignmentMediaAccess({
        assignmentId: assignmentAId,
        userId: learnerId,
        assetId,
      });
      assert.match(learnerAccess.url, /^https?:\/\//);
      const downloaded = await fetch(learnerAccess.url);
      assert.equal(downloaded.status, 200);

      const adminAccess = await issueAdminAssignmentMediaAccess({
        courseId: courseAId,
        assignmentId: assignmentAId,
        assetId,
      });
      assert.match(adminAccess.url, /^https?:\/\//);

      await assert.rejects(
        () =>
          issueLearnerAssignmentMediaAccess({
            assignmentId: assignmentAId,
            userId: teacherBId,
            assetId,
          }),
        (error) => error?.code === 'COURSE_ACCESS_REQUIRED'
      );
    }

    versionAttachmentId = getUuid();
    await database.insert(schema.assignmentVersionAttachment).values({
      id: versionAttachmentId,
      assignmentVersionId: assignmentSummary.assignment.versionId,
      assetId: file.asset.id,
      type: 'attachment',
      title: 'answer.pdf',
      sortOrder: 0,
      createdAt: now,
    });
    const assignmentFileAccess = await issueLearnerAssignmentAttachmentAccess(
      learnerId,
      versionAttachmentId
    );
    assert.equal((await fetch(assignmentFileAccess.downloadUrl)).status, 200);

    await assert.rejects(
      () =>
        issueAdminAssignmentMediaAccess({
          courseId: courseBId,
          assignmentId: assignmentAId,
          assetId: assetIds[0],
        }),
      (error) => error?.code === 'NOT_FOUND'
    );

    await assert.rejects(
      () =>
        createSubmission({
          assignmentId: assignmentAId,
          userId: learnerId,
          courseVersionId: assignmentSummary.courseVersionId,
          lessonId: assignmentSummary.lessonId,
          contentDoc,
          expectedAssignmentVersionId: assignmentSummary.assignment.versionId,
        }),
      (error) =>
        error?.code === 'SUBMISSION_ATTACHMENT_INVALID' ||
        error?.code === 'SUBMISSION_ATTEMPT_LIMIT'
    );
    const relationsAfterRetry = await database
      .select({ assetId: schema.submissionAttachment.assetId })
      .from(schema.submissionAttachment)
      .where(eq(schema.submissionAttachment.submissionId, submissionId));
    assert.equal(relationsAfterRetry.length, 3);
  } finally {
    if (versionAttachmentId) {
      await database
        .delete(schema.assignmentVersionAttachment)
        .where(eq(schema.assignmentVersionAttachment.id, versionAttachmentId));
    }
    if (submissionId) {
      await database
        .delete(schema.submissionAttachment)
        .where(eq(schema.submissionAttachment.submissionId, submissionId));
      await database
        .delete(schema.submissionReview)
        .where(eq(schema.submissionReview.submissionId, submissionId));
      await database
        .delete(schema.submission)
        .where(eq(schema.submission.id, submissionId));
    }
    if (assetIds.length) {
      await database
        .delete(schema.mediaUploadSession)
        .where(inArray(schema.mediaUploadSession.assetId, assetIds));
      await database
        .delete(schema.mediaAsset)
        .where(inArray(schema.mediaAsset.id, assetIds));
    }
    for (const key of objectKeys) {
      await r2ObjectStore
        .deleteObject({ bucketClass: 'private-business', key })
        .catch(() => undefined);
    }
    await rm(tempDir, { recursive: true, force: true });
  }
});
