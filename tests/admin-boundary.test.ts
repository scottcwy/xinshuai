import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('query cache scope changes whenever the authenticated user changes', async () => {
  const { authQueryScope } = await import('../src/lib/query-client');

  assert.equal(authQueryScope(undefined, true), 'session-pending');
  assert.equal(authQueryScope(null, false), 'anonymous');
  assert.equal(authQueryScope('admin-1', false), 'user:admin-1');
  assert.notEqual(
    authQueryScope('admin-1', false),
    authQueryScope('student-1', false)
  );
});

test('root query provider is keyed by the authenticated user scope', async () => {
  const rootRoute = await readFile(
    new URL('../src/routes/__root.tsx', import.meta.url),
    'utf8'
  );

  assert.match(rootRoute, /useSession/);
  assert.match(rootRoute, /authQueryScope\(/);
  assert.match(rootRoute, /getQueryClient\(queryScope\)/);
  assert.match(rootRoute, /key=\{queryScope\}/);
});

test('current-user queries include the authenticated user identity', async () => {
  const hook = await readFile(
    new URL('../src/hooks/use-user-permissions.ts', import.meta.url),
    'utf8'
  );
  const layout = await readFile(
    new URL('../src/components/app-layout.tsx', import.meta.url),
    'utf8'
  );

  assert.match(hook, /useSession/);
  assert.match(hook, /queryKey: \['user-permissions', userId, endpoint\]/);
  assert.match(
    hook,
    /enabled: enabled && !sessionPending && Boolean\(userId\)/
  );
  assert.match(layout, /queryKey: \['user-info', session\?\.user\?\.id\]/);
});

test('Dashboard-specific components do not import backend modules', async () => {
  const directory = new URL('../src/components/admin/', import.meta.url);
  const entries = await readdir(directory, { withFileTypes: true });
  const sources = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
      .map((entry) => readFile(new URL(entry.name, directory), 'utf8'))
  );

  for (const source of sources) assert.doesNotMatch(source, /@\/modules\//);
});

test('AppLayout loads permissions for page-only permission gates', async () => {
  const layout = await readFile(
    new URL('../src/components/app-layout.tsx', import.meta.url),
    'utf8'
  );

  assert.match(
    layout,
    /const permissionsEnabled =\s*!!session\?\.user && \(permissionGate \|\| pagePermissionGate\);/
  );
  assert.match(layout, /if \(!permissionGate && !pagePermissionGate\) return;/);
  assert.match(
    layout,
    /\(permissionGate \|\| pagePermissionGate\) && permissionsQuery\.isPending/
  );
  assert.match(
    layout,
    /\(permissionGate \|\| pagePermissionGate\) && permissionsQuery\.isError/
  );
});

test('AppLayout locks the unauthorized admin redirect to one navigation', async () => {
  const layout = await readFile(
    new URL('../src/components/app-layout.tsx', import.meta.url),
    'utf8'
  );
  const unauthorizedBranch = layout.slice(
    layout.indexOf('if (!hasRequiredPermission || !hasPagePermission)'),
    layout.indexOf(
      '}, [',
      layout.indexOf('if (!hasRequiredPermission || !hasPagePermission)')
    )
  );

  assert.match(
    unauthorizedBranch,
    /if \(!redirectingRef\.current\) \{\s*redirectingRef\.current = true;\s*router\.push\(unauthorizedRedirect\);\s*\}/
  );
});

test('AdminErrorState does not redirect an expired API session back into sign-in', async () => {
  const state = await readFile(
    new URL('../src/components/admin/admin-state.tsx', import.meta.url),
    'utf8'
  );

  assert.doesNotMatch(state, /useRouter/);
  assert.doesNotMatch(state, /router\.push\([\s\S]*sign-in/);
  assert.match(state, /登录状态已失效/);
  assert.match(state, /刷新页面/);
});

async function collectAdminSources(directory: URL): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const sources: string[] = [];

  for (const entry of entries) {
    const path = new URL(
      `${entry.name}${entry.isDirectory() ? '/' : ''}`,
      directory
    );
    if (entry.isDirectory()) {
      sources.push(...(await collectAdminSources(path)));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      sources.push(await readFile(path, 'utf8'));
    }
  }

  return sources;
}

test('Dashboard route sources use only the admin API namespace', async () => {
  const sources = await collectAdminSources(
    new URL('../src/routes/admin/', import.meta.url)
  );
  const nonAdminApiCalls = sources.flatMap(
    (source) => source.match(/['"`]\/api\/(?!admin\/)[^'"`]*/g) ?? []
  );

  assert.deepEqual(nonAdminApiCalls, []);

  const route = await readFile(
    new URL('../src/routes/admin/route.tsx', import.meta.url),
    'utf8'
  );
  assert.match(route, /includeMembershipGate=\{false\}/);
});
