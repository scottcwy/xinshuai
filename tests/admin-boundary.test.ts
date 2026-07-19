import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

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
