import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ensureAssignmentFixture } from './edge-assignment-fixture.mjs';

test('assignment media quota counts unbound assets only; binding releases slots and cleanup is idempotent', async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const { db } = await import('../../src/core/db/index.ts');
  const schema = await import('../../src/config/db/schema.ts');
  const { and, eq, inArray, isNull, like, sql } = await import('drizzle-orm');
  const { cleanupAssignmentMedia, createAssignmentNonVideoUpload } =
    await import('../../src/modules/media/assignment-upload.ts');
  const { updateAssignment } =
    await import('../../src/modules/assignments/service.ts');
  const database = db();

  const fixture = await ensureAssignmentFixture();
  const { teacherAId, assignmentAId } = fixture;
  const [assignmentA] = await database
    .select()
    .from(schema.assignment)
    .where(eq(schema.assignment.id, assignmentAId))
    .limit(1);
  assert.ok(assignmentA, 'fixture assignment A missing');

  const puts = [];
  const deletes = [];
  const objectStore = {
    putObject: async (input) => {
      puts.push(input.key);
    },
    deleteObject: async (input) => {
      deletes.push(input.key);
    },
  };
  const clamav = { scan: async () => ({ status: 'clean' }) };

  let counter = 0;
  const tempDir = await mkdtemp(join(tmpdir(), 'assignment-quota-'));
  const makeParsed = async () => {
    const name = `q-${counter++}.png`;
    const tempPath = join(tempDir, name);
    await writeFile(
      tempPath,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    return {
      file: {
        filename: name,
        mimeType: 'image/png',
        tempPath,
        sizeBytes: 8,
        sha256: `sha-${name}`,
      },
    };
  };
  const now = new Date();

  // Make reruns idempotent: drop unbound assignment-media leftovers from a
  // previous interrupted run (bound assets keep their references).
  const unboundLeftovers = await database
    .select({ id: schema.mediaAsset.id })
    .from(schema.mediaAsset)
    .where(
      and(
        eq(schema.mediaAsset.ownerUserId, teacherAId),
        eq(schema.mediaAsset.bucketClass, 'private-business'),
        isNull(schema.mediaAsset.deletedAt),
        sql`pending_expires_at IS NOT NULL`,
        like(schema.mediaAsset.sourceKey, `assignment-media/${teacherAId}/%`)
      )
    );
  if (unboundLeftovers.length) {
    await database.delete(schema.mediaUploadSession).where(
      inArray(
        schema.mediaUploadSession.assetId,
        unboundLeftovers.map((row) => row.id)
      )
    );
    await database.delete(schema.mediaAsset).where(
      inArray(
        schema.mediaAsset.id,
        unboundLeftovers.map((row) => row.id)
      )
    );
  }

  const assetIds = [];
  let againAssetId = null;
  let orphanId = null;
  try {
    // 5 unbound uploads succeed.
    for (let i = 0; i < 5; i++) {
      const result = await createAssignmentNonVideoUpload({
        actorId: teacherAId,
        assignmentId: assignmentAId,
        parsed: await makeParsed(),
        clamav,
        objectStore,
        now,
      });
      assetIds.push(result.asset.id);
    }
    assert.equal(new Set(assetIds).size, 5);

    // 6th unbound upload is rejected (frozen non-video limit is 5).
    await assert.rejects(
      async () =>
        createAssignmentNonVideoUpload({
          actorId: teacherAId,
          assignmentId: assignmentAId,
          parsed: await makeParsed(),
          clamav,
          objectStore,
          now,
        }),
      (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
    );

    // Bind the 5 assets by saving a new version through the real service.
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '作业正文' }] },
        ...assetIds.map((assetId) => ({
          type: 'assetImage',
          attrs: { assetId },
        })),
      ],
    };
    await updateAssignment({
      assignmentId: assignmentAId,
      name: assignmentA.name,
      contentDoc: doc,
      expectedCurrentVersionId: assignmentA.currentVersionId,
      actorId: teacherAId,
    });

    // Binding cleared pendingExpiresAt (asset drops out of the in-flight count).
    const bound = await database
      .select()
      .from(schema.mediaAsset)
      .where(inArray(schema.mediaAsset.id, assetIds));
    for (const row of bound) {
      assert.equal(
        row.pendingExpiresAt,
        null,
        'bound asset must lose its pending TTL'
      );
    }

    // P1-1 regression: uploading again after bind must succeed.
    const again = await createAssignmentNonVideoUpload({
      actorId: teacherAId,
      assignmentId: assignmentAId,
      parsed: await makeParsed(),
      clamav,
      objectStore,
      now,
    });
    assert.ok(again.asset.id);
    againAssetId = again.asset.id;

    // Cleanup: seed an expired unbound asset + stale session, then run the
    // daily task. Referenced (bound) assets must stay untouched.
    orphanId = 'orphan-asset-' + counter;
    const orphanKey = `assignment-media/${teacherAId}/${orphanId}/original.png`;
    const sessionId = 'orphan-session-' + counter;
    const past = new Date(now.getTime() - 25 * 60 * 60 * 1000);
    // Make reruns idempotent: drop leftovers from a previous failed run.
    await database
      .delete(schema.mediaUploadSession)
      .where(eq(schema.mediaUploadSession.id, sessionId));
    await database
      .delete(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, orphanId));
    await database.insert(schema.mediaAsset).values({
      id: orphanId,
      kind: 'attachment',
      bucketClass: 'private-business',
      title: '',
      sourceKey: orphanKey,
      manifestKey: null,
      originalName: 'orphan.png',
      mimeType: 'image/png',
      sha256: 'sha-orphan',
      createdBy: teacherAId,
      ownerUserId: teacherAId,
      pendingExpiresAt: past,
      status: 'ready',
      errorCode: null,
      errorMessage: null,
      durationSeconds: null,
      sizeBytes: 8,
      deletedAt: null,
      createdAt: past,
      updatedAt: past,
    });
    await database.insert(schema.mediaUploadSession).values({
      id: sessionId,
      actorId: teacherAId,
      kind: 'attachment',
      assetId: orphanId,
      bucketClass: 'private-business',
      sourceKey: orphanKey,
      originalName: 'orphan.png',
      mimeType: 'image/png',
      declaredSizeBytes: 8,
      status: 'completed',
      uploadId: null,
      scopeType: 'assignment',
      scopeId: assignmentAId,
      expiresAt: past,
      confirmedAt: past,
      errorCode: null,
      errorMessage: null,
      createdAt: past,
      updatedAt: past,
    });

    const cleanupResult = await cleanupAssignmentMedia({
      now,
      objectStore,
    });
    assert.equal(cleanupResult.errors.length, 0);

    const [orphan] = await database
      .select()
      .from(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, orphanId));
    assert.ok(
      orphan.deletedAt,
      'unreferenced expired asset must be soft-deleted'
    );
    assert.ok(
      deletes.includes(orphanKey),
      'orphan object must be deleted from storage'
    );
    const [session] = await database
      .select()
      .from(schema.mediaUploadSession)
      .where(eq(schema.mediaUploadSession.id, sessionId));
    assert.equal(session.status, 'expired');

    const stillBound = await database
      .select()
      .from(schema.mediaAsset)
      .where(inArray(schema.mediaAsset.id, assetIds));
    for (const row of stillBound) {
      assert.equal(row.deletedAt, null, 'bound assets must survive cleanup');
    }

    // Idempotent: a second run is a no-op and does not error.
    const secondRun = await cleanupAssignmentMedia({ now, objectStore });
    assert.equal(secondRun.errors.length, 0);
  } finally {
    // 清理本测试创建的绑定资产（FK 安全顺序），避免残留引用让后续
    // media-edge-worker-crash 等测试的清理钩子删除 media_asset 失败。
    const cleanupAssetIds = [...assetIds];
    if (againAssetId) cleanupAssetIds.push(againAssetId);
    if (orphanId) cleanupAssetIds.push(orphanId);
    if (cleanupAssetIds.length) {
      await database
        .delete(schema.assignmentVersionAttachment)
        .where(
          inArray(schema.assignmentVersionAttachment.assetId, cleanupAssetIds)
        );
      await database
        .delete(schema.mediaUploadSession)
        .where(inArray(schema.mediaUploadSession.assetId, cleanupAssetIds));
      await database
        .delete(schema.mediaAsset)
        .where(inArray(schema.mediaAsset.id, cleanupAssetIds));
    }
    await rm(tempDir, { recursive: true, force: true });
  }
});
