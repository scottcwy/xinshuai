import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readTable = () =>
  readFile(
    new URL('../src/components/data-table.tsx', import.meta.url),
    'utf8'
  );

test('DataTable returns to the last valid page when totals shrink', async () => {
  const table = await readTable();

  assert.match(
    table,
    /useEffect\(\(\) => \{[\s\S]*?if \(page > totalPages\)[\s\S]*?onPageChange\(totalPages\)/
  );
});

test('DataTable search input has an accessible name', async () => {
  const table = await readTable();

  assert.match(
    table,
    /<Input[\s\S]*?aria-label=\{\s*searchPlaceholder \|\|\s*labels\?\.searchPlaceholder \|\|\s*m\['common\.search\.placeholder'\]\(\)\s*\}/
  );
});

test('DataTable gives the table and empty result an accessible status', async () => {
  const table = await readTable();

  assert.match(table, /tableLabel\?: string/);
  assert.match(table, /<Table aria-label=\{tableLabel\} aria-busy=\{busy\}/);
  assert.match(table, /<TableCell[\s\S]*?role="status"[\s\S]*?emptyText/);
});

test('DataTable visibly announces refresh while retaining previous rows', async () => {
  const table = await readTable();

  assert.match(table, /loading && data\.length > 0[\s\S]*?正在刷新/);
  assert.match(table, /aria-live="polite"/);
});

test('DataTable renders shared errors in a compact table-safe state', async () => {
  const table = await readTable();

  assert.match(table, /<AdminErrorState[\s\S]*compact/);
});

test('DataTable disables pagination while a refresh is in flight', async () => {
  const table = await readTable();

  assert.match(table, /disabled=\{page <= 1 \|\| busy\}/);
  assert.match(table, /disabled=\{page >= totalPages \|\| busy\}/);
});

test('DataTable does not write stale column preferences during a column reload', async () => {
  const table = await readTable();

  assert.match(table, /loadedPreferenceSignatureRef/);
  assert.match(
    table,
    /loadedPreferenceSignatureRef\.current = preferenceSignature/
  );
  assert.match(
    table,
    /loadedPreferenceSignatureRef\.current !== preferenceSignature/
  );
});

test('DataTable enlarges pagination targets on narrow viewports', async () => {
  const table = await readTable();

  assert.equal(
    (table.match(/className="min-h-11 sm:min-h-8"/g) ?? []).length,
    2
  );
});

test('DataTable delegates horizontal scrolling to the shared Table container', async () => {
  const table = await readTable();

  assert.doesNotMatch(table, /<div className="overflow-x-auto">\s*<Table/);
});
