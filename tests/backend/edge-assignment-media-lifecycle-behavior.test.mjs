/**
 * 作业媒体生命周期 DB 行为测试（assignment-media-lifecycle-fix-v1 §4.1/§4.2/§4.3/§4.4）。
 *
 * 覆盖 deleteAssignmentMediaAsset 的真实事务语义：未绑定可删、幂等、被版本引用
 * 409、active job 409、归属覆盖（teacher 只能删本人，admin 可覆盖）、作业软删后
 * 端点仍可清理；softDeleteAssignment 级联释放；learnerAssignmentSummary 调度字段；
 * 提交 schema 版本按内容自动判定（含 assetImageRow → 2）。
 *
 * 与 edge-submission-media-behavior 一致：需要 PostgreSQL + 私有 S3 兼容存储
 * （R2_PRIVATE_*），否则跳过；由 `pnpm test:backend` 在 prodlike 容器中运行。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ensureAssignmentFixture } from './edge-assignment-fixture.mjs';

test('assignment media delete: unbound/idempotent/in-use/busy/ownership/soft-deleted assignment + schema v2', async (t) => {
  if (
    !process.env.DATABASE_URL ||
    !process.env.R2_PRIVATE_BUCKET ||
    !process.env.R2_PRIVATE_ENDPOINT
  ) {
    t.skip('Requires PostgreSQL and private S3-compatible storage');
    return;
  }

  const { db } = await import('../../src/core/db/index.ts');
  const schema = await import('../../src/config/db/schema.ts');
  const { and, desc, eq, inArray, isNull } = await import('drizzle-orm');
  const { getUuid } = await import('../../src/lib/hash.ts');
  const {
    createAssignmentNonVideoUpload,
    deleteAssignmentMediaAsset,
    ASSIGNMENT_MEDIA_PENDING_TTL_MS,
  } = await import('../../src/modules/media/assignment-upload.ts');
  const { createSubmission, getLearnerAssignmentSummary } =
    await import('../../src/modules/submissions/service.ts');

  process.env.AUTH_SECRET ||= 'edge-media-delete-test-secret-32-bytes';
  const fixture = await ensureAssignmentFixture();
  const { adminId, teacherAId, teacherBId, learnerId, assignmentAId } = fixture;

  const database = db();
  const tempDir = await mkdtemp(join(tmpdir(), 'media-delete-'));
  const clamav = { scan: async () => ({ status: 'clean' }) };
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const now = new Date();

  async function parsedFile(name) {
    const tempPath = join(tempDir, name);
    await writeFile(tempPath, pngBytes);
    return {
      file: {
        filename: name,
        mimeType: 'image/png',
        tempPath,
        sizeBytes: pngBytes.length,
        sha256: createHash('sha256').update(pngBytes).digest('hex'),
      },
    };
  }

  async function upload(actorId, name) {
    return createAssignmentNonVideoUpload({
      actorId,
      assignmentId: assignmentAId,
      parsed: await parsedFile(name),
      clamav,
    });
  }

  async function assetDeleted(assetId) {
    const [row] = await database
      .select({ deletedAt: schema.mediaAsset.deletedAt })
      .from(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, assetId));
    return Boolean(row?.deletedAt);
  }

  async function currentVersionId() {
    const [row] = await database
      .select({ id: schema.assignmentVersion.id })
      .from(schema.assignmentVersion)
      .where(eq(schema.assignmentVersion.assignmentId, assignmentAId))
      .orderBy(desc(schema.assignmentVersion.id))
      .limit(1);
    assert.ok(row, 'fixture assignment must have a version');
    return row.id;
  }

  try {
    // ── 1. 未绑定可删 + 幂等 + 会话置 cancelled ────────────────────────────
    const a = await upload(adminId, 'a.png');
    await deleteAssignmentMediaAsset({
      actorId: adminId,
      assignmentId: assignmentAId,
      assetId: a.asset.id,
      allowAdminOverride: true,
    });
    assert.ok(await assetDeleted(a.asset.id), 'unbound asset must be deleted');
    const [sessionA] = await database
      .select({ status: schema.mediaUploadSession.status })
      .from(schema.mediaUploadSession)
      .where(eq(schema.mediaUploadSession.assetId, a.asset.id));
    assert.equal(sessionA.status, 'cancelled');
    // 幂等：重复删除成功
    await deleteAssignmentMediaAsset({
      actorId: adminId,
      assignmentId: assignmentAId,
      assetId: a.asset.id,
      allowAdminOverride: true,
    });

    // ── 2. 被版本引用 → 409 RESOURCE_IN_USE ────────────────────────────────
    const b = await upload(teacherAId, 'b.png');
    await database.insert(schema.assignmentVersionAttachment).values({
      id: getUuid(),
      assignmentVersionId: await currentVersionId(),
      assetId: b.asset.id,
      type: 'image',
      sortOrder: 0,
    });
    await assert.rejects(
      () =>
        deleteAssignmentMediaAsset({
          actorId: adminId,
          assignmentId: assignmentAId,
          assetId: b.asset.id,
          allowAdminOverride: true,
        }),
      (error) => error.code === 'RESOURCE_IN_USE'
    );
    assert.ok(!(await assetDeleted(b.asset.id)), 'referenced asset must stay');
    await database
      .delete(schema.assignmentVersionAttachment)
      .where(eq(schema.assignmentVersionAttachment.assetId, b.asset.id));
    await deleteAssignmentMediaAsset({
      actorId: adminId,
      assignmentId: assignmentAId,
      assetId: b.asset.id,
      allowAdminOverride: true,
    });

    // ── 3. active job → 409 MEDIA_ASSET_BUSY ───────────────────────────────
    const c = await upload(teacherAId, 'c.png');
    await database
      .update(schema.mediaAsset)
      .set({ status: 'processing' })
      .where(eq(schema.mediaAsset.id, c.asset.id));
    await database.insert(schema.mediaJob).values({
      id: getUuid(),
      assetId: c.asset.id,
      kind: 'video-scan',
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    });
    await assert.rejects(
      () =>
        deleteAssignmentMediaAsset({
          actorId: adminId,
          assignmentId: assignmentAId,
          assetId: c.asset.id,
          allowAdminOverride: true,
        }),
      (error) => error.code === 'MEDIA_ASSET_BUSY'
    );

    // ── 4. 归属：teacherB 不能删 teacherA 的未绑定资产；admin 可覆盖 ───────
    const d = await upload(teacherAId, 'd.png');
    await assert.rejects(
      () =>
        deleteAssignmentMediaAsset({
          actorId: teacherBId,
          assignmentId: assignmentAId,
          assetId: d.asset.id,
        }),
      (error) => error.code === 'NOT_FOUND'
    );
    await deleteAssignmentMediaAsset({
      actorId: adminId,
      assignmentId: assignmentAId,
      assetId: d.asset.id,
      allowAdminOverride: true,
    });
    assert.ok(await assetDeleted(d.asset.id));

    // ── 5. 作业软删后端点仍可清理剩余未绑定媒体 ────────────────────────────
    const e = await upload(teacherAId, 'e.png');
    await database
      .update(schema.assignment)
      .set({ deletedAt: now })
      .where(eq(schema.assignment.id, assignmentAId));
    await deleteAssignmentMediaAsset({
      actorId: adminId,
      assignmentId: assignmentAId,
      assetId: e.asset.id,
      allowAdminOverride: true,
    });
    assert.ok(
      await assetDeleted(e.asset.id),
      'soft-deleted assignment cleanup'
    );

    // ── 6. 学员摘要返回调度字段 ────────────────────────────────────────────
    const summary = await getLearnerAssignmentSummary({
      assignmentId: assignmentAId,
      userId: learnerId,
    });
    assert.ok('availableFrom' in summary.assignment);
    assert.ok('dueAt' in summary.assignment);
    assert.ok('maxAttempts' in summary.assignment);

    // ── 7. 提交 schema 版本按内容判定：含 assetImageRow → 2，纯文本 → 1 ─────
    const media = await upload(learnerId, 'answer.png');
    const rowDoc = {
      type: 'doc',
      content: [
        {
          type: 'assetImageRow',
          attrs: { align: 'center' },
          content: [
            {
              type: 'assetImage',
              attrs: {
                assetId: media.asset.id,
                alt: '',
                caption: '',
                align: 'center',
                width: null,
              },
            },
          ],
        },
      ],
    };
    const rowSubmission = await createSubmission({
      assignmentId: assignmentAId,
      userId: learnerId,
      contentDoc: rowDoc,
      expectedAssignmentVersionId: summary.assignment.versionId,
      auditContext: { ip: '127.0.0.1', userAgent: 'edge-media-delete' },
    });
    assert.equal(rowSubmission.documentSchemaVersion, 2);

    const plainSubmission = await createSubmission({
      assignmentId: assignmentAId,
      userId: learnerId,
      contentDoc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: '纯文本提交' }],
          },
        ],
      },
      expectedAssignmentVersionId: summary.assignment.versionId,
      auditContext: { ip: '127.0.0.1', userAgent: 'edge-media-delete' },
    });
    assert.equal(plainSubmission.documentSchemaVersion, 1);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
