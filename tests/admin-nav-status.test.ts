import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('navigation status suffixes match the current Dashboard implementation state', async () => {
  const route = await readFile(
    new URL('src/routes/admin/route.tsx', root),
    'utf8'
  );

  assert.match(
    route,
    /href: '\/admin\/courses'[\s\S]*?label: m\['admin\.nav\.courses'\]\(\)/
  );
  assert.match(
    route,
    /href: '\/admin\/alerts'[\s\S]*?label: m\['admin\.nav\.alerts'\]\(\)/
  );
  assert.match(
    route,
    /href: '\/admin\/audit-log'[\s\S]*?label: m\['admin\.nav\.audit_log'\]\(\)/
  );
  assert.match(
    route,
    /href: '\/admin\/course-access'[\s\S]*?label: m\['admin\.nav\.course_access'\]\(\)/
  );
  assert.match(
    route,
    /href: '\/admin\/course-orders'[\s\S]*?label: m\['admin\.nav\.course_orders'\]\(\)/
  );
  assert.match(
    route,
    /href: '\/admin\/inquiries'[\s\S]*?label: pending\(m\['admin\.nav\.inquiries'\]\(\)\)/
  );
});
