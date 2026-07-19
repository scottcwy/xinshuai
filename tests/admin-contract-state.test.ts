import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('contract pages distinguish a connected endpoint from empty data', async () => {
  const state = await read('src/components/admin/admin-state.tsx');
  const page = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /connected\?: boolean/);
  assert.match(state, /字段契约待接入/);
  assert.match(state, /connected \?/);
  assert.match(page, /retrying=\{query\.isFetching\}/);
  assert.doesNotMatch(page, /query\.isSuccess && \(\s*<AdminEmptyState/);
});

test('overview consumes its contract endpoint with shared loading and error states', async () => {
  const overview = await read('src/routes/admin/index.tsx');

  assert.match(
    overview,
    /apiGet<unknown>\('\/api\/admin\/dashboard\/overview'\)/
  );
  assert.match(overview, /queryKey: \['admin-dashboard-overview'\]/);
  assert.match(overview, /retry: false/);
  assert.match(overview, /AdminLoadingState/);
  assert.match(overview, /AdminErrorState/);
  assert.match(overview, /onRetry=\{\(\) => overviewQuery\.refetch\(\)\}/);
  assert.match(overview, /AdminContractState[\s\S]*connected/);
  assert.doesNotMatch(overview, /query\.data\.[a-zA-Z_]+/);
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

  assert.match(state, /重新检查接口/);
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

test('site content routes expose the frozen workflow as contract states', async () => {
  const siteConfig = await read('src/routes/admin/site-config.tsx');
  const homeContent = await read('src/routes/admin/home-content.tsx');
  const state = await read('src/components/admin/admin-state.tsx');

  for (const source of [siteConfig, homeContent]) {
    assert.match(source, /workflow=/);
    for (const operation of ['草稿', '预览', '发布', '版本', '回滚']) {
      assert.match(source, new RegExp(operation));
    }
  }
  assert.match(state, /AdminContractWorkflowState/);
  assert.match(state, /字段契约待接入/);
});

test('blocked dashboard routes expose their workflow stages without enabling writes', async () => {
  const workflows: Record<string, string[]> = {
    'cases.tsx': ['结构化字段', '排序与显隐', '软删除'],
    'team.tsx': ['结构化字段', '排序与显隐', '软删除'],
    'brand.tsx': ['结构化字段', '排序与显隐', '软删除'],
    'social-links.tsx': ['结构化字段', '排序与显隐', 'HTTPS 链接'],
    'inquiries.tsx': ['查询筛选', '标记已读', '软删除'],
    'grading.tsx': ['提交列表', '提交版本', '批改历史'],
    'learner-progress.tsx': ['课程筛选', '学习进度', '历史提交与反馈'],
    'media.tsx': ['资产列表', '处理状态', '错误与引用', '软删除'],
    'media-tasks.tsx': ['任务状态', '租约与尝试次数', '脱敏错误', '人工重试'],
    'storage.tsx': ['容量视图', '阈值状态', '备份预留'],
    'settings.tsx': ['脱敏读取', '固定 Schema 写入', '审计记录'],
  };

  for (const [path, operations] of Object.entries(workflows)) {
    const source = await read(`src/routes/admin/${path}`);
    assert.match(source, /workflow=\{/);
    for (const operation of operations) {
      assert.match(source, new RegExp(operation));
    }
    assert.doesNotMatch(source, /api(Post|Put|Patch|Delete)\(/);
  }
});

test('contract risk workflows expose impact and keep password actions disabled', async () => {
  const state = await read('src/components/admin/admin-state.tsx');
  const paths = [
    'src/routes/admin/site-config.tsx',
    'src/routes/admin/home-content.tsx',
  ];

  assert.match(state, /export function AdminContractRiskState/);
  assert.match(state, /当前密码/);
  assert.match(state, /字段契约待接入/);
  assert.match(state, /role="group"[\s\S]*aria-disabled="true"/);
  for (const path of paths) {
    const source = await read(path);
    assert.match(source, /riskOperations=\{/);
  }
});

test('unfrozen contract pages do not invent stable error codes', async () => {
  const paths = [
    'src/routes/admin/route.tsx',
    'src/routes/admin/brand.tsx',
    'src/routes/admin/cases.tsx',
    'src/routes/admin/courses.tsx',
    'src/routes/admin/grading.tsx',
    'src/routes/admin/inquiries.tsx',
    'src/routes/admin/media-tasks.tsx',
    'src/routes/admin/media.tsx',
    'src/routes/admin/social-links.tsx',
    'src/routes/admin/team.tsx',
  ];

  for (const path of paths) {
    const source = await read(path);
    assert.doesNotMatch(
      source,
      /409 CONFLICT|404 NOT_FOUND|409 VERSION_CONFLICT/
    );
  }
});
