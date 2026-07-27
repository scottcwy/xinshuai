import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('media task page does not announce loading before a job id is submitted', async () => {
  const source = await readFile(
    new URL('src/routes/admin/media-tasks.tsx', root),
    'utf8'
  );

  assert.match(source, /jobId && jobQuery\.isPending/);
});

test('media task query action meets the narrow viewport touch target', async () => {
  const source = await readFile(
    new URL('src/routes/admin/media-tasks.tsx', root),
    'utf8'
  );

  assert.match(source, /<Button[\s\S]*?className="min-h-11 sm:min-h-8"/);
});

test('user list is an index sibling so the user detail route can render', async () => {
  const listRoute = new URL('src/routes/admin/users/index.tsx', root);
  const parentRoute = new URL('src/routes/admin/users.tsx', root);

  await assert.doesNotReject(() => access(listRoute));
  await assert.rejects(() => access(parentRoute));
});
