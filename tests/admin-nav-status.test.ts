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
    /href: '\/admin\/inquiries'[\s\S]*?label: m\['admin\.nav\.inquiries'\]\(\)/
  );
  assert.match(
    route,
    /href: '\/admin\/brand'[\s\S]*?label: m\['admin\.nav\.brand'\]\(\)[\s\S]*?requirePermission: 'site-content\.read'/
  );
  assert.match(
    route,
    /href: '\/admin\/social-links'[\s\S]*?label: m\['admin\.nav\.social_links'\]\(\)[\s\S]*?requirePermission: 'site-content\.read'/
  );
  assert.match(
    route,
    /href: '\/admin\/cases'[\s\S]*?label: m\['admin\.nav\.cases'\]\(\)[\s\S]*?requirePermission: 'site-content\.read'/
  );
  assert.match(
    route,
    /href: '\/admin\/team'[\s\S]*?label: m\['admin\.nav\.team'\]\(\)[\s\S]*?requirePermission: 'site-content\.read'/
  );
  assert.match(
    route,
    /href: '\/admin\/storage'[\s\S]*?label: m\['admin\.nav\.storage_capacity'\]\(\)[\s\S]*?requirePermission: 'media\.read'/
  );
});
