import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

import { parseAdminMediaJobFilters } from '../src/modules/media/job-list-policy';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('media job list filters parse allowlisted values', () => {
  assert.deepEqual(
    parseAdminMediaJobFilters(
      new URLSearchParams({
        status: 'failed',
        kind: 'transcode',
        assetId: ' asset-1 ',
      })
    ),
    { status: 'failed', kind: 'transcode', assetId: 'asset-1' }
  );
  assert.deepEqual(parseAdminMediaJobFilters(new URLSearchParams()), {
    status: undefined,
    kind: undefined,
    assetId: undefined,
  });
});

test('media job list filters reject unknown and unbounded values', () => {
  for (const params of [
    new URLSearchParams({ status: 'cancelled' }),
    new URLSearchParams({ kind: 'thumbnail' }),
    new URLSearchParams({ assetId: 'x'.repeat(192) }),
  ]) {
    assert.throws(
      () => parseAdminMediaJobFilters(params),
      (error: unknown) =>
        (error as { code?: unknown })?.code === 'VALIDATION_ERROR'
    );
  }
});

test('media job history route and service preserve object scope and stable pagination', async () => {
  await access(new URL('src/routes/api/admin/media-jobs/index.ts', root));
  const [route, service] = await Promise.all([
    read('src/routes/api/admin/media-jobs/index.ts'),
    read('src/modules/media/management-service.ts'),
  ]);

  assert.match(route, /requirePermission\(request, 'media\.read'\)/);
  assert.match(route, /parsePageParams/);
  assert.match(route, /parseAdminMediaJobFilters/);
  assert.match(route, /listAdminMediaJobs/);
  assert.match(route, /respPage/);
  assert.match(service, /export async function listAdminMediaJobs/);
  assert.match(service, /visibleAssetCondition/);
  assert.match(service, /innerJoin\(mediaAsset/);
  assert.match(service, /desc\(mediaJob\.createdAt\)/);
  assert.match(service, /asc\(mediaJob\.id\)/);
});

test('media task page defaults to history and opens selected tasks without raw IDs', async () => {
  const page = await read('src/routes/admin/media-tasks.tsx');

  assert.match(page, /queryKey:\s*\[\s*'admin-media-jobs',\s*page,/);
  assert.match(page, /\/api\/admin\/media-jobs\?\$\{params\}/);
  assert.match(page, /normalizeAdminMediaJobList/);
  assert.match(page, /<DataTable/);
  assert.match(page, /任务历史/);
  assert.match(page, /全部任务状态/);
  assert.match(
    page,
    /<SelectValue>\{jobStatusFilterLabel\(status\)\}<\/SelectValue>/
  );
  assert.match(
    page,
    /<SelectValue>\{jobKindFilterLabel\(kind\)\}<\/SelectValue>/
  );
  assert.doesNotMatch(
    page,
    /任务标识|素材标识|任务 ID|素材 ID|assetIdInput|media-job-id/
  );
  assert.match(page, /setJobId\(item\.id\)/);
  assert.match(
    page,
    /\/api\/admin\/media-jobs\/\$\{encodeURIComponent\(jobId\)\}/
  );
  assert.match(
    page,
    /\/api\/admin\/media-jobs\/\$\{encodeURIComponent\(id\)\}\/retry/
  );
});

test('media task retry follows the replacement job and refreshes all media views', async () => {
  const page = await read('src/routes/admin/media-tasks.tsx');

  assert.match(page, /onSuccess:\s*\(result\)/);
  assert.match(page, /assertRetryMediaJobResponse\(result/);
  assert.match(page, /setJobId\([^)]*\.id\)/);
  assert.match(page, /queryKey:\s*\['admin-media-assets'\]/);
  assert.match(page, /queryKey:\s*\['admin-operations-media'\]/);
  assert.match(page, /assertRetryMediaJobResponse/);
});

test('media asset upload refreshes asset, task, and operations lists together', async () => {
  const page = await read('src/routes/admin/media.tsx');

  assert.match(page, /invalidateKeys:\s*\[[\s\S]*admin-media-assets/);
  assert.match(page, /admin-media-jobs/);
  assert.match(page, /admin-operations-media/);
  assert.match(page, /queryKey:\s*\['admin-media-asset',\s*input\.id\]/);
  assert.match(page, /queryKey:\s*\['admin-media-asset',\s*id\]/);
});

test('media upload rejects a ready response with a missing ID or wrong MIME', async () => {
  const page = await read('src/routes/admin/media.tsx');

  assert.match(page, /asset\?\.id/);
  assert.match(page, /asset\?\.mimeType/);
  assert.match(page, /normalizeMediaMime/);
});

test('media filters render user-facing selected labels', async () => {
  const page = await read('src/routes/admin/media.tsx');

  assert.match(
    page,
    /<SelectValue>\{mediaKindFilterLabel\(kind\)\}<\/SelectValue>/
  );
  assert.match(
    page,
    /<SelectValue>\{mediaStatusFilterLabel\(status\)\}<\/SelectValue>/
  );
});
