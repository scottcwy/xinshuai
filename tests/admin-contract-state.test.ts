import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('contract pages distinguish a connected endpoint from empty data', async () => {
  const state = await read('src/components/admin/admin-state.tsx');
  const page = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /connected\?: boolean/);
  assert.match(state, /功能暂不可用/);
  assert.match(state, /connected \?/);
  assert.match(page, /retrying=\{query\.isFetching\}/);
  assert.doesNotMatch(page, /query\.isSuccess && \(\s*<AdminEmptyState/);
});

test('overview consumes its contract endpoint with shared loading and error states', async () => {
  const overview = await read('src/routes/admin/index.tsx');

  assert.match(
    overview,
    /apiGet<AdminDashboardOverview>\('\/api\/admin\/dashboard\/overview'\)/
  );
  assert.match(overview, /queryKey: \['admin-dashboard-overview'\]/);
  assert.match(overview, /retry: false/);
  assert.match(overview, /AdminLoadingState/);
  assert.match(overview, /AdminErrorState/);
  assert.match(overview, /onRetry=\{\(\) => overviewQuery\.refetch\(\)\}/);
  assert.match(overview, /overviewCards\(overviewQuery\.data\)/);
  assert.doesNotMatch(overview, /AdminContractState/);
});

test('overview consumes the frozen storage capacity endpoint for its storage summary', async () => {
  const overview = await read('src/routes/admin/index.tsx');

  assert.match(overview, /apiGet<AdminStorageCapacity \| null>/);
  assert.match(overview, /'\/api\/admin\/storage\/capacity'/);
  assert.match(overview, /queryKey: \['admin-storage-capacity'\]/);
  assert.match(overview, /query\.isPending/);
  assert.match(overview, /query\.isError/);
  assert.match(overview, /query\.refetch\(\)/);
  assert.match(overview, /publicAssetsBytes/);
  assert.match(overview, /courseMediaBytes/);
  assert.match(overview, /attachmentsBytes/);
  assert.match(overview, /backupsBytes/);
  assert.match(overview, /budgetBytes/);
  assert.match(overview, /!overviewQuery\.isSuccess/);
});

test('shared admin status states expose accessible alert semantics', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /role="alert"/);
  assert.match(state, /role="status"/);
});

test('shared conflict state uses wording for version and domain conflicts', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /发生冲突/);
});

test('contract workflow phases expose disabled status semantics', async () => {
  const state = await read('src/components/admin/admin-state.tsx');
  const start = state.indexOf('export function AdminContractWorkflowState');
  const end = state.indexOf(
    'export interface AdminContractRiskOperation',
    start
  );
  const workflow = state.slice(start, end);

  assert.match(workflow, /aria-label=\{title\}/);
  assert.match(workflow, /aria-disabled="true"/);
  assert.match(workflow, /<Badge[\s\S]*role="status"/);
});

test('contract blockers use an unavailable state icon instead of a loading icon', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(
    state,
    /connected \? \([\s\S]*?CheckCircle2[\s\S]*?\) : \([\s\S]*?CircleOff/
  );
  assert.doesNotMatch(state, /LoaderCircle/);
});

test('contract pages can recheck an endpoint without a second request layer', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /重新检查状态/);
  assert.match(state, /query\.refetch\(\)/);
  assert.match(state, /disabled=\{query\.isFetching\}/);
  assert.match(state, /RefreshCw/);
});

test('frozen contract queries keep 404 as a missing resource state', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.doesNotMatch(
    state,
    /query\.error\.status === 404\s*&&\s*\(\s*<AdminContractState/
  );
  assert.match(
    state,
    /query\.isError[\s\S]*<AdminErrorState[\s\S]*onRetry=\{\(\) => query\.refetch\(\)\}/
  );
});

test('site content routes expose the real version workflow and fixed schema editors', async () => {
  const siteConfig = await read('src/routes/admin/site-config.tsx');
  const homeContent = await read('src/routes/admin/home-content.tsx');
  const page = await read('src/routes/admin/-site-content-page.tsx');
  const editor = await read('src/routes/admin/-site-content-editor.tsx');
  const types = await read('src/routes/admin/-site-content-types.ts');

  for (const source of [siteConfig, homeContent]) {
    assert.match(source, /SiteContentPage/);
    assert.doesNotMatch(source, /AdminContractRoutePage/);
  }
  for (const operation of ['草稿', '预览', '发布', '版本', '回滚']) {
    assert.match(page, new RegExp(operation));
  }
  assert.match(page, /SiteContentDraftEditor/);
  assert.match(page, /HomeContentDraftEditor/);
  assert.match(editor, /apiPut/);
  assert.match(editor, /siteConfigDraftSchema/);
  assert.match(editor, /homeContentDraftSchema/);
  assert.match(types, /export const siteConfigDraftSchema/);
  assert.match(types, /export const homeContentDraftSchema/);
  for (const field of [
    'brandName',
    'inquiryServices',
    'hero',
    'businesses',
    'faq',
    'cta',
  ]) {
    assert.match(types, new RegExp(field));
  }
  for (const endpoint of ['/preview', '/publish', '/versions', '/rollback']) {
    assert.match(page, new RegExp(endpoint.replace('/', '\\/')));
  }
});

test('learner progress and settings consume their implemented contracts', async () => {
  const [progress, settings] = await Promise.all([
    read('src/routes/admin/learner-progress.tsx'),
    read('src/routes/admin/settings.tsx'),
  ]);

  assert.match(progress, /\/api\/admin\/learner-progress/);
  assert.match(progress, /admin-learner-progress/);
  assert.match(progress, /<DataTable/);
  assert.match(progress, /课程筛选/);
  assert.doesNotMatch(progress, /AdminContractRoutePage/);

  assert.match(settings, /apiGet<AdminConfigSchema>/);
  assert.match(settings, /apiGet<AdminCustomConfig\[]>/);
  assert.match(settings, /apiPost/);
  assert.match(settings, /\/api\/admin\/config/);
  assert.match(settings, /settings\.write/);
  assert.doesNotMatch(settings, /AdminContractRoutePage/);
});

test('storage capacity page consumes the frozen read-only contract', async () => {
  const storage = await read('src/routes/admin/storage.tsx');

  assert.match(storage, /\/api\/admin\/storage\/capacity/);
  for (const field of [
    'publicAssetsBytes',
    'courseMediaBytes',
    'attachmentsBytes',
    'backupsBytes',
    'totalBytes',
    'budgetBytes',
    'warningThresholdBytes',
    'videoBlockThresholdBytes',
    'videoUploadsBlocked',
    'collectedAt',
    'stale',
  ]) {
    assert.match(storage, new RegExp(field));
  }
  assert.match(storage, /AdminLoadingState/);
  assert.match(storage, /AdminErrorState/);
  assert.match(storage, /AdminEmptyState/);
  assert.match(storage, /videoUploadsBlocked/);
  assert.match(storage, /warningThresholdBytes/);
  assert.match(storage, /videoBlockThresholdBytes/);
  assert.doesNotMatch(storage, /AdminContractRoutePage/);
  assert.doesNotMatch(storage, /api(Post|Put|Patch|Delete)\(/);
});

test('course lesson video selection uses the frozen ready media filter', async () => {
  const picker = await read('src/routes/admin/-media-asset-picker.tsx');
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const lessons = await read('src/routes/admin/courses/-lessons-section.tsx');

  assert.match(picker, /\/api\/admin\/media-assets/);
  assert.match(picker, /params\.set\('kind', kind\)/);
  assert.match(picker, /kind\?: 'image' \| 'video'/);
  assert.match(picker, /params\.set\('status', 'ready'\)/);
  assert.match(picker, /value: string \| null/);
  assert.match(picker, /onChange: \(assetId: string \| null\)/);
  assert.match(picker, /AdminErrorState/);
  assert.match(picker, /AdminEmptyState/);
  assert.match(picker, /aria-label=\{`清除已选\$\{assetLabel\}资产`\}/);
  assert.match(lessons, /MediaAssetPicker/);
  assert.doesNotMatch(lessons, /媒体上传尚未接入/);
  assert.doesNotMatch(detail, /媒体上传尚未接入/);
});

test('media pages consume frozen management APIs including paginated job history', async () => {
  const media = await read('src/routes/admin/media.tsx');
  const shared = await read('src/routes/admin/-media-shared.tsx');
  const tasks = await read('src/routes/admin/media-tasks.tsx');

  assert.match(media, /\/api\/admin\/media-assets/);
  assert.match(media, /FormData/);
  assert.match(media, /Idempotency-Key/);
  assert.match(media, /playback-token/);
  assert.match(media, /AdminConflictState/);
  assert.match(media, /AdminErrorState/);
  assert.match(shared, /isConflict/);
  assert.match(media, /reloadAfterConflict/);
  assert.match(media, /idempotencyKey/);
  assert.match(media, /media\.write/);

  assert.match(
    tasks,
    /\/api\/admin\/media-jobs\/\$\{encodeURIComponent\(jobId\)\}/
  );
  assert.match(
    tasks,
    /\/api\/admin\/media-jobs\/\$\{encodeURIComponent\(id\)\}\/retry/
  );
  assert.match(tasks, /通过任务标识查询处理进度/);
  assert.doesNotMatch(tasks, /当前 API 未提供全量任务列表/);
  assert.match(tasks, /\/api\/admin\/media-jobs\?\$\{params\}/);
  assert.match(tasks, /AdminConflictState/);
  assert.match(tasks, /AdminErrorState/);
  assert.match(tasks, /media\.write/);
});

test('media assets expose the frozen createdBy server-side filter', async () => {
  const media = await read('src/routes/admin/media.tsx');

  assert.match(media, /createdBy/);
  assert.match(media, /params\.set\('createdBy'/);
  assert.match(media, /media-created-by/);
  assert.match(media, /应用筛选/);
});

test('media assets expose a detail view backed by the frozen single-asset endpoint', async () => {
  const media = await read('src/routes/admin/media.tsx');
  const detailDialog = await read('src/routes/admin/-media-detail-dialog.tsx');

  assert.match(media, /selectedAsset/);
  assert.match(
    media,
    /\/api\/admin\/media-assets\/\$\{encodeURIComponent\(selectedAsset!\.id\)\}/
  );
  assert.match(media, /queryKey: \['admin-media-asset', selectedAsset\?\.id\]/);
  assert.match(media, /详情/);
  assert.match(media, /AdminErrorState/);
  assert.match(detailDialog, /detailQuery\.refetch\(\)/);
  assert.match(detailDialog, /errorCode/);
  assert.match(media, /durationSeconds/);
});

test('media task detail can load the related asset through the frozen asset endpoint', async () => {
  const tasks = await read('src/routes/admin/media-tasks.tsx');

  assert.match(tasks, /assetQuery/);
  assert.match(
    tasks,
    /\/api\/admin\/media-assets\/\$\{encodeURIComponent\(job!?\.assetId\)\}/
  );
  assert.match(tasks, /queryKey: \['admin-media-asset', job\?\.assetId\]/);
  assert.match(tasks, /素材详情/);
  assert.match(tasks, /normalizeAdminMediaAsset/);
  assert.match(tasks, /assetQuery\.refetch\(\)/);
});

test('site content rollback exposes impact and requires current password', async () => {
  const page = await read('src/routes/admin/-site-content-page.tsx');

  assert.match(page, /当前密码/);
  assert.match(page, /目标版本/);
  assert.match(page, /操作后果/);
  assert.match(page, /sourceVersion/);
  assert.match(page, /variant="destructive"/);
  assert.match(page, /AdminConflictState/);
});

test('unfrozen contract pages do not invent stable error codes', async () => {
  const paths = [
    'src/routes/admin/route.tsx',
    'src/routes/admin/brand.tsx',
    'src/routes/admin/courses/index.tsx',
    'src/routes/admin/-grading-assignment-selector.tsx',
    'src/routes/admin/-grading-review-dialog.tsx',
    'src/routes/admin/-grading-shared.tsx',
    'src/routes/admin/grading.tsx',
    'src/routes/admin/media-tasks.tsx',
    'src/routes/admin/media.tsx',
    'src/routes/admin/social-links.tsx',
  ];

  for (const path of paths) {
    const source = await read(path);
    assert.doesNotMatch(
      source,
      /409 CONFLICT|404 NOT_FOUND|409 VERSION_CONFLICT/
    );
  }
});
