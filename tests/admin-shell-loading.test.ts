import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('AppLayout uses one shared skeleton for every shell loading gate', async () => {
  const state = await read('src/components/admin/admin-state.tsx');
  const layout = await read('src/components/app-layout.tsx');

  assert.match(state, /export function AdminShellLoadingState/);
  assert.match(state, /label = '正在加载管理后台'/);
  assert.doesNotMatch(state, /正在加载 Dashboard/);
  assert.match(layout, /AdminShellLoadingState/);
  assert.doesNotMatch(
    layout,
    /bg-background flex min-h-screen items-center justify-center p-6/
  );
});

test('shared Dashboard states expose status semantics and wrap contract copy', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(
    state,
    /export function AdminLoadingState[\s\S]*?role="status"[\s\S]*?aria-busy="true"/
  );
  assert.match(
    state,
    /<dd className="font-mono text-xs break-all">\{endpoint\}<\/dd>/
  );
  assert.match(state, /<dd className="min-w-0 break-words">\{fields\}<\/dd>/);
  assert.match(
    state,
    /<dd className="min-w-0 break-words">\{errorCodes\}<\/dd>/
  );
  assert.match(state, /className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"/);
});

test('empty state is announced as a status instead of being mistaken for an error', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(
    state,
    /export function AdminEmptyState[\s\S]*?<p className="font-medium" role="status"/
  );
});

test('compact admin states use a short surface for tables and dialogs', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /if \(compact\)[\s\S]*cn\(className, 'min-h-24'\)/);
});

test('Dashboard page labels use compact product typography', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(
    state,
    /\{eyebrow && \(\s*<p className="text-muted-foreground mb-1 text-xs font-medium">/
  );
  assert.doesNotMatch(state, /tracking-\[0\.18em\].*uppercase/);
  assert.doesNotMatch(
    state,
    /<h1 className="text-2xl font-semibold tracking-tight/
  );
});

test('shared Dashboard errors localize network failures for the Chinese V1 UI', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /error\.code === 'NETWORK_ERROR'/);
  assert.match(state, /网络请求失败，请检查网络连接后重试/);
});
