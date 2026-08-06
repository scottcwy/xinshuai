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
  'src/routes/admin/course-orders.tsx',
  'src/routes/admin/credits.tsx',
  'src/routes/admin/payments.tsx',
  'src/routes/admin/subscriptions.tsx',
  'src/routes/admin/users/$userId.tsx',
  'src/routes/admin/courses/-lessons-section.tsx',
  'src/routes/admin/-grading-review-dialog.tsx',
  'src/routes/admin/-site-content-page.tsx',
  'src/routes/admin/-site-content-editor.tsx',
  'src/routes/admin/index.tsx',
  'src/routes/admin/social-links.tsx',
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

test('operator pages hide raw identifiers and internal diagnostics', async () => {
  const [
    brand,
    media,
    mediaDetailDialog,
    mediaTasks,
    audit,
    courseAccess,
    operations,
    operationsMedia,
    pickers,
    alerts,
    state,
    layout,
  ] = await Promise.all([
    read('src/routes/admin/brand.tsx'),
    read('src/routes/admin/media.tsx'),
    read('src/routes/admin/-media-detail-dialog.tsx'),
    read('src/routes/admin/media-tasks.tsx'),
    read('src/routes/admin/audit-log.tsx'),
    read('src/routes/admin/course-access.tsx'),
    read('src/routes/admin/operations/index.tsx'),
    read('src/routes/admin/operations/media.tsx'),
    read('src/routes/admin/-admin-entity-pickers.tsx'),
    read('src/routes/admin/alerts.tsx'),
    read('src/components/admin/admin-state.tsx'),
    read('src/components/app-layout.tsx'),
  ]);

  const operatorCopy = [
    brand,
    media,
    mediaDetailDialog,
    mediaTasks,
    audit,
    courseAccess,
    operations,
    operationsMedia,
    pickers,
    alerts,
    state,
    layout,
  ].join('\n');

  for (const phrase of [
    '素材标识',
    '创建人标识',
    '任务标识',
    '任务 ID',
    '对象标识',
    '操作者标识',
    '处理人标识',
    '告警标识',
    '素材 ID',
    '用户 ID',
    '课程 ID',
    '作业 ID',
    '附件 ID',
    '服务标识',
    '条目标识',
    'Worker',
    '版本哈希',
    'Media Worker',
    'Worker ID',
    '来源：',
    '采集：',
    'errorCodes=',
    'managementRoles: string[]',
  ]) {
    assert.equal(operatorCopy.includes(phrase), false, phrase);
  }

  assert.doesNotMatch(mediaDetailDialog, /\{detailQuery\.data\.id\}/);
  assert.doesNotMatch(mediaDetailDialog, /\{detailQuery\.data\.createdBy\}/);
  assert.doesNotMatch(mediaTasks, /任务标识：\{job\.id\}/);
  assert.doesNotMatch(
    mediaTasks,
    /\{asset\.title \|\| asset\.originalName \|\| asset\.id\}/
  );
  assert.doesNotMatch(courseAccess, /\{grant\.sourceId\}/);
  assert.doesNotMatch(pickers, /\|\| user\.id/);
  assert.doesNotMatch(pickers, /\{course\.id\}/);
  assert.doesNotMatch(
    operationsMedia,
    /item\.errorMessage \|\| item\.errorCode/
  );

  const courseOrders = await read('src/routes/admin/course-orders.tsx');
  const credits = await read('src/routes/admin/credits.tsx');
  const payments = await read('src/routes/admin/payments.tsx');
  const subscriptions = await read('src/routes/admin/subscriptions.tsx');
  const userDetail = await read('src/routes/admin/users/$userId.tsx');
  const lessons = await read('src/routes/admin/courses/-lessons-section.tsx');
  const grading = await read('src/routes/admin/-grading-review-dialog.tsx');
  const siteContent = await read('src/routes/admin/-site-content-page.tsx');
  const siteEditor = await read('src/routes/admin/-site-content-editor.tsx');
  const overview = await read('src/routes/admin/index.tsx');
  const socialLinks = await read('src/routes/admin/social-links.tsx');

  assert.doesNotMatch(courseOrders, /用户：\{order\.userId\}/);
  assert.doesNotMatch(courseOrders, /课程：\{order\.courseId\}/);
  assert.doesNotMatch(courseOrders, /按用户 ID筛选|按课程 ID筛选/);
  assert.doesNotMatch(credits, /c\.userEmail \|\| c\.userId/);
  assert.doesNotMatch(payments, /o\.userEmail \|\| o\.userId/);
  assert.doesNotMatch(subscriptions, /s\.userEmail \|\| s\.userId/);
  assert.doesNotMatch(userDetail, /用户 ID|\{user\.id\}/);
  assert.doesNotMatch(lessons, /\{assignment\.name\} · \{assignment\.id\}/);
  assert.doesNotMatch(
    grading,
    /attachment\.originalName \|\| attachment\.assetId/
  );
  assert.doesNotMatch(
    siteContent,
    /<(?:div|dd|p|span|td)[^>]*>\s*\{version\.id\}\s*<\/(?:div|dd|p|span|td)>/
  );
  assert.doesNotMatch(siteEditor, /label="(?:服务标识|条目标识)"/);
  assert.doesNotMatch(overview, /version\.slice\(/);
  assert.doesNotMatch(overview, />Worker</);
  assert.doesNotMatch(socialLinks, /素材标识/);
});

test('brand defaults and footer contain only the current site identity', async () => {
  const [config, settings, footer, credit, labels] = await Promise.all([
    read('src/config/index.ts'),
    read('src/modules/config/settings.ts'),
    read('src/components/site-footer.tsx'),
    read('src/components/site-credit.tsx'),
    read('src/components/admin/admin-labels.ts'),
  ]);
  const source = [config, settings, footer, credit, labels].join('\n');

  assert.match(config, /浮光 AIGC/);
  assert.doesNotMatch(
    source,
    /ShipAny|shipany|hersoul\.cn|Ship your SaaS faster|shipany\.ai/
  );
  assert.doesNotMatch(settings, /original ShipAny/);
  assert.doesNotMatch(source, /BuiltWithShipAny|shipany\.ai/);
  assert.doesNotMatch(labels, /return message;/);
  assert.doesNotMatch(labels, /labels\[status\] \|\| status/);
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
