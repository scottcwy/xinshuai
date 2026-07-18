import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  assertSiteContentKey,
  parseSiteContentPayload,
  SITE_CONTENT_KEYS,
} from '../../src/modules/site-content/policy.ts';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('site content accepts only the two frozen document keys', () => {
  assert.deepEqual([...SITE_CONTENT_KEYS], ['site-config', 'home-content']);
  assert.doesNotThrow(() => assertSiteContentKey('site-config'));
  assert.doesNotThrow(() => assertSiteContentKey('home-content'));
  assert.throws(
    () => assertSiteContentKey('arbitrary-page'),
    (error) => error.code === 'INVALID_CONTENT_KEY'
  );
});

test('site content payloads are structured JSON objects', () => {
  assert.deepEqual(parseSiteContentPayload({ hero: { title: '浮光' } }), {
    hero: { title: '浮光' },
  });
  assert.throws(
    () => parseSiteContentPayload([]),
    (error) => error.code === 'VALIDATION_ERROR'
  );
  assert.throws(
    () => parseSiteContentPayload('raw html'),
    (error) => error.code === 'VALIDATION_ERROR'
  );
});

test('site content schema keeps draft, published versions, and audit history separate', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const siteContentDocument = table\(/);
    assert.match(schema, /export const siteContentVersion = table\(/);
    assert.match(schema, /export const auditLog = table\(/);
    assert.match(schema, /uq_site_content_version_document_version/);
  }
});

test('site content routes expose optimistic draft, publish, preview, versions, and rollback endpoints', async () => {
  const routes = await Promise.all([
    read('src/routes/api/admin/site-content/$key.ts'),
    read('src/routes/api/admin/site-content/$key/draft.ts'),
    read('src/routes/api/admin/site-content/$key/preview.ts'),
    read('src/routes/api/admin/site-content/$key/publish.ts'),
    read('src/routes/api/admin/site-content/$key/versions.ts'),
    read('src/routes/api/admin/site-content/$key/rollback.ts'),
  ]);
  assert.match(routes[0], /site-content\.read/);
  assert.match(routes[1], /site-content\.write/);
  assert.match(routes[2], /site-content\.read/);
  assert.match(routes[3], /site-content\.publish/);
  assert.match(routes[4], /site-content\.read/);
  assert.match(routes[5], /site-content\.publish/);
  assert.match(routes[5], /verifyCurrentPassword/);
  assert.match(routes[1], /VERSION_CONFLICT|version/);
  assert.match(routes[3], /VERSION_CONFLICT|version/);
});
