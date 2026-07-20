import assert from 'node:assert/strict';
import test from 'node:test';

async function loadAdapters() {
  return import('../src/routes/admin/-site-content-types').catch((error) => {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ERR_MODULE_NOT_FOUND') return null;
    throw error;
  });
}

test('site content adapters normalize document and version aliases', async () => {
  const adapters = await loadAdapters();
  assert.ok(adapters, 'site content adapter module should exist');

  assert.deepEqual(
    adapters.normalizeSiteContentDocument({
      key: 'site-config',
      draft_json: { title: '草稿' },
      schema_version: 2,
      version: 3,
      published_version: 2,
      published_at: '2026-07-19T08:00:00.000Z',
      updated_by: 'admin-1',
      updated_at: '2026-07-19T09:00:00.000Z',
    }),
    {
      key: 'site-config',
      draft: { title: '草稿' },
      schemaVersion: 2,
      version: 3,
      publishedVersion: 2,
      publishedAt: '2026-07-19T08:00:00.000Z',
      published: null,
      updatedBy: 'admin-1',
      updatedAt: '2026-07-19T09:00:00.000Z',
    }
  );

  assert.deepEqual(
    adapters.normalizeSiteContentVersion({
      id: 'version-1',
      version: 2,
      content_json: { title: '已发布' },
      published_by: 'admin-1',
      published_at: '2026-07-19T08:00:00.000Z',
      source_version_id: null,
    }),
    {
      id: 'version-1',
      version: 2,
      content: { title: '已发布' },
      publishedBy: 'admin-1',
      publishedAt: '2026-07-19T08:00:00.000Z',
      sourceVersionId: null,
    }
  );
});

test('site content adapters fail closed for malformed payloads', async () => {
  const adapters = await loadAdapters();
  assert.ok(adapters, 'site content adapter module should exist');

  assert.deepEqual(adapters.normalizeSiteContentDocument(null), {
    key: '',
    draft: {},
    schemaVersion: 1,
    version: 0,
    publishedVersion: null,
    publishedAt: null,
    published: null,
    updatedBy: null,
    updatedAt: null,
  });
  assert.deepEqual(adapters.normalizeSiteContentVersions(null), []);
});
