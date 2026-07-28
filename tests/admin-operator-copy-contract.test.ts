import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

const operatorRoutes = [
  'src/routes/admin/users/index.tsx',
  'src/routes/admin/users/$userId.tsx',
  'src/routes/admin/roles.tsx',
  'src/routes/admin/permissions.tsx',
  'src/routes/admin/site-config.tsx',
  'src/routes/admin/home-content.tsx',
  'src/routes/admin/-site-content-page.tsx',
  'src/routes/admin/-site-content-editor.tsx',
  'src/routes/admin/cases.tsx',
  'src/routes/admin/-cases-shared.tsx',
  'src/routes/admin/-cases-form-fields.tsx',
  'src/routes/admin/-cases-delete-dialog.tsx',
  'src/routes/admin/team.tsx',
  'src/routes/admin/-team-shared.tsx',
  'src/routes/admin/-team-form-fields.tsx',
  'src/routes/admin/-team-delete-dialog.tsx',
  'src/routes/admin/brand.tsx',
  'src/routes/admin/social-links.tsx',
  'src/routes/admin/inquiries.tsx',
  'src/routes/admin/media.tsx',
  'src/routes/admin/-media-shared.tsx',
  'src/routes/admin/-media-upload-dialog.tsx',
  'src/routes/admin/-media-detail-dialog.tsx',
  'src/routes/admin/-media-edit-dialogs.tsx',
  'src/routes/admin/-media-playback-dialog.tsx',
  'src/routes/admin/media-tasks.tsx',
  'src/routes/admin/storage.tsx',
  'src/routes/admin/alerts.tsx',
  'src/routes/admin/audit-log.tsx',
  'src/routes/admin/-site-content-types.ts',
];

test('non-course admin pages keep operator copy free of implementation terms', async () => {
  const sources = await Promise.all(operatorRoutes.map(read));
  const source = sources.join('\n');

  assert.doesNotMatch(source, /权限码由代码和迁移注册/);
  assert.doesNotMatch(source, /权限代码/);
  assert.doesNotMatch(source, /固定 JSON 结构/);
  assert.doesNotMatch(source, /Schema v/);
  assert.doesNotMatch(source, /内部预览/);
  assert.doesNotMatch(source, /没有 users\.write/);
  assert.doesNotMatch(source, /需要 roles\.read 和 users\.roles\.write/);
  assert.doesNotMatch(source, /权限注册表 id: string/);
  assert.doesNotMatch(source, /errorCodes=/);
  assert.doesNotMatch(source, /Worker 无心跳/);
  assert.doesNotMatch(source, /通知错误码/);
  assert.doesNotMatch(source, /MIME/);
  assert.doesNotMatch(source, /变更前|变更后/);
  assert.doesNotMatch(source, /User-Agent|固定字段|接口地址|通用 HTTP/);
  assert.doesNotMatch(source, /JSON\.stringify\(/);
});

test('operator pages retain only secondary identifiers needed for operations', async () => {
  const [brand, media, mediaDetailDialog, audit] = await Promise.all([
    read('src/routes/admin/brand.tsx'),
    read('src/routes/admin/media.tsx'),
    read('src/routes/admin/-media-detail-dialog.tsx'),
    read('src/routes/admin/audit-log.tsx'),
  ]);

  assert.match(brand, /素材标识/);
  assert.match(mediaDetailDialog, /素材标识/);
  assert.match(audit, /对象标识|操作者标识/);
  assert.doesNotMatch(brand, /Logo 资产 ID/);
  assert.doesNotMatch(media, /按创建者 ID 筛选|资产 ID/);
  assert.doesNotMatch(mediaDetailDialog, /资产 ID/);
  assert.doesNotMatch(audit, /对象 ID|操作者 ID/);
});

test('audit copy names every current role and assignment operation', async () => {
  const audit = await read('src/routes/admin/audit-log.tsx');

  for (const action of [
    'assignment.create',
    'assignment.delete',
    'assignment.publish',
    'assignment.update',
    'assignment.version.restore',
    'lesson.assignments.update',
    'role.created',
    'role.deleted',
    'role.updated',
    'submission.review.invalidate',
    'user.roles_changed',
  ]) {
    assert.match(audit, new RegExp(`'${action.replaceAll('.', '\\.')}':`));
  }

  for (const resource of ['assignment', 'lesson', 'submission_review']) {
    assert.match(audit, new RegExp(`\\b${resource}:`));
  }
});
