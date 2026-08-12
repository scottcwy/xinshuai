/**
 * 作业媒体删除/取消契约（docs/specs/assignment-media-lifecycle-fix-v1.md §4.1/§4.5）。
 *
 * 服务端：管理端/学员端 DELETE 路由、作业域管理端 cancel 路由、先锁行后查引用、
 * 归属覆盖（media.write 管理员 vs 上传者）、attachment kind、幂等、配额释放、
 * 删除作业级联释放版本附件（保留有提交历史的版本）。
 */
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const exists = async (path) => access(new URL(path, root));

test('admin assignment media DELETE route exists and gates on assignments.write', async () => {
  const path =
    'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId.ts';
  await exists(path);
  const route = await read(path);
  assert.match(route, /handlers: \{ DELETE \}/);
  assert.match(route, /requireCoursePermission/);
  assert.match(route, /'assignments\.write'/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /deleteAssignmentMediaAsset/);
  assert.match(route, /allowAdminOverride: true/);
  assert.match(route, /assignmentErrorResponse/);
});

test('learner assignment media DELETE route requires session, origin, and scope', async () => {
  const path = 'src/routes/api/me/assignments/$assignmentId/media/$assetId.ts';
  await exists(path);
  const route = await read(path);
  assert.match(route, /handlers: \{ DELETE \}/);
  assert.match(route, /requireActiveSessionUser/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /assertLearnerAssignmentMediaScope/);
  assert.match(route, /deleteAssignmentMediaAsset/);
  assert.match(route, /assignmentErrorResponse/);
});

test('admin assignment-scoped cancel route exists and uses assignments.write', async () => {
  const path =
    'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId/cancel-processing.ts';
  await exists(path);
  const route = await read(path);
  assert.match(route, /handlers: \{ POST \}/);
  assert.match(route, /requireCoursePermission/);
  assert.match(route, /'assignments\.write'/);
  assert.match(route, /requireSafeMutationOrigin/);
  assert.match(route, /cancelAdminAssignmentMediaProcessing/);
  assert.match(route, /assignmentErrorResponse/);
});

test('delete locks the asset row before scope/reference checks (P1-1)', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const del = service.slice(
    service.indexOf('export async function deleteAssignmentMediaAsset'),
    service.indexOf(
      'export async function cancelAdminAssignmentMediaProcessing'
    )
  );
  const lock = del.indexOf("for('update')");
  const reference = del.indexOf('isAssetReferenced(tx, asset.id)');
  const scope = del.indexOf('assertAssignmentDeletionScope');
  assert.ok(lock !== -1, 'delete must lock the asset row');
  assert.ok(lock < reference, 'lock must precede reference check');
  assert.ok(lock < scope || scope === -1, 'lock must precede scope check');
  // 锁内完成引用检查与软删
  assert.match(del, /\.for\('update'\)/);
  assert.match(del, /isNull\(mediaAsset\.deletedAt\)/);
});

test('delete scope lookup does not filter assignment.deletedAt (P1-2)', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const scope = service.slice(
    service.indexOf('async function assertAssignmentDeletionScope'),
    service.indexOf('export type DeleteAssignmentMediaAssetInput')
  );
  assert.match(scope, /\.from\(assignment\)/);
  assert.doesNotMatch(scope, /isNull\(assignment\.deletedAt\)/);
  assert.match(scope, /courseId/);
  assert.match(scope, /isNull\(course\.deletedAt\)/);
});

test('delete supports attachment kind and never reuses the media-library kind whitelist', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const del = service.slice(
    service.indexOf('export async function deleteAssignmentMediaAsset'),
    service.indexOf(
      'export async function cancelAdminAssignmentMediaProcessing'
    )
  );
  // 资产查询只按 bucketClass/sourceKey 过滤，不按 kind 白名单
  assert.doesNotMatch(del, /inArray\(mediaAsset\.kind/);
  assert.match(del, /like\(mediaAsset\.sourceKey, 'assignment-media\/%'\)/);
  assert.match(del, /deleteMediaAssetStorage\(deleted\)/);
});

test('delete is idempotent, cancels the session, audits, and reports cleanup failure', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const del = service.slice(
    service.indexOf('export async function deleteAssignmentMediaAsset'),
    service.indexOf(
      'export async function cancelAdminAssignmentMediaProcessing'
    )
  );
  assert.match(del, /媒体资产不存在或不可用/);
  assert.match(del, /deletedAt: now/);
  assert.match(del, /status: 'cancelled'/);
  assert.match(del, /assignment\.media\.delete/);
  assert.match(del, /RESOURCE_IN_USE/);
  assert.match(del, /MEDIA_ASSET_BUSY/);
  assert.match(del, /MEDIA_STATE_CONFLICT/);
  assert.match(del, /MEDIA_STORAGE_CLEANUP_FAILED/);
  assert.match(del, /reportMediaStorageCleanupFailure\(deleted\.id, error\)/);
});

test('delete ownership: non-admin must own the upload; media.write overrides (P2-2)', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const del = service.slice(
    service.indexOf('export async function deleteAssignmentMediaAsset'),
    service.indexOf(
      'export async function cancelAdminAssignmentMediaProcessing'
    )
  );
  assert.match(del, /session\.actorId !== input\.actorId/);
  assert.match(del, /asset\.ownerUserId !== input\.actorId/);
  assert.match(del, /hasPermission\(input\.actorId, 'media\.write'\)/);
  assert.match(del, /allowAdminOverride/);
});

test('admin assignment-scoped cancel reuses the cancel transaction and cleans storage', async () => {
  const service = await read('src/modules/media/assignment-upload.ts');
  const cancel = service.slice(
    service.indexOf(
      'export async function cancelAdminAssignmentMediaProcessing'
    ),
    service.indexOf('async function isAssetReferenced')
  );
  assert.match(cancel, /\.for\('update'\)/);
  assert.match(cancel, /cancelProcessingMediaAssetInTransaction/);
  assert.match(cancel, /deleteMediaAssetStorage\(asset\)/);
  assert.match(cancel, /reportMediaStorageCleanupFailure\(asset\.id, error\)/);
  assert.match(cancel, /MEDIA_STORAGE_CLEANUP_FAILED/);
  assert.match(cancel, /session\.actorId !== input\.actorId/);
  assert.match(cancel, /hasPermission\(input\.actorId, 'media\.write'\)/);
});

test('assignment deletion releases only versions without submissions', async () => {
  const service = await read('src/modules/assignments/service.ts');
  const soft = service.slice(
    service.indexOf('export async function softDeleteAssignment'),
    service.indexOf('export async function listLessonAssignmentIds')
  );
  assert.match(
    soft,
    /selectDistinct\(\{ assignmentVersionId: submission\.assignmentVersionId \}\)/
  );
  assert.match(soft, /retainedVersionIds/);
  assert.match(soft, /releaseVersionIds/);
  assert.match(soft, /delete\(assignmentVersionAttachment\)/);
  assert.match(soft, /releasedMediaCount/);
});

test('learner assignment summary and submission schema version contracts exist', async () => {
  const [summaryService, submissionService] = await Promise.all([
    read('src/modules/submissions/service.ts'),
    read('src/modules/submissions/service.ts'),
  ]);
  assert.match(summaryService, /availableFrom: context\.availableFrom/);
  assert.match(summaryService, /dueAt: context\.dueAt/);
  assert.match(summaryService, /maxAttempts: context\.maxAttempts/);
  assert.match(submissionService, /contentDocContainsAssetImageRow/);
  assert.match(submissionService, /ASSIGNMENT_DOC_SCHEMA_VERSION/);
  assert.match(submissionService, /SUBMISSION_DOC_SCHEMA_VERSION/);
});

test('policy accepts assetImageRow only as a 1-4 assetImage block container', async () => {
  const policy = await read('src/modules/assignments/policy.ts');
  assert.match(policy, /ASSIGNMENT_DOC_SCHEMA_VERSION = 2/);
  assert.match(policy, /'assetImageRow'/);
  assert.match(policy, /assetImageRow: new Set\(\['assetImage'\]\)/);
  assert.match(policy, /图片行不能为空/);
  assert.match(policy, /图片行最多 4 张图片/);
  assert.match(policy, /图片行只允许包含图片节点/);
  assert.match(policy, /blockquote: new Set\(\['text', 'hardBreak'\]\)/);
});
