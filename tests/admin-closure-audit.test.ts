import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('RBAC mutation routes pass actor and request audit context to services', async () => {
  const [roles, roleDetail, userRoles] = await Promise.all([
    read('src/routes/api/admin/roles/index.ts'),
    read('src/routes/api/admin/roles/$roleId.ts'),
    read('src/routes/api/admin/users/$userId/roles.ts'),
  ]);

  assert.match(roles, /requestAuditContext\(request\)/);
  assert.match(roles, /actorId: current\.user\.id/);
  assert.match(roleDetail, /requestAuditContext\(request\)/);
  assert.match(roleDetail, /actorId: current\.user\.id/);
  assert.match(userRoles, /requestAuditContext\(request\)/);
  assert.match(userRoles, /actorId: current\.user\.id/);
});

test('RBAC role and user-role mutations write business audits in their transactions', async () => {
  const service = await read('src/modules/rbac/service.ts');

  for (const action of [
    'role.created',
    'role.updated',
    'role.deleted',
    'user.roles_changed',
  ]) {
    assert.match(
      service,
      new RegExp(`action: '${action.replace('.', '\\\.')}'`)
    );
  }

  assert.match(service, /writeAuditLogInTransaction\(tx/);
  assert.match(service, /before: \{[\s\S]*?after: \{/);
});

test('media management maps media state conflicts to HTTP 409', async () => {
  const [http, assetRoute, jobRoute, retryRoute] = await Promise.all([
    read('src/modules/media/http.ts'),
    read('src/routes/api/admin/media-assets/$assetId.ts'),
    read('src/routes/api/admin/media-jobs/$jobId.ts'),
    read('src/routes/api/admin/media-jobs/$jobId/retry.ts'),
  ]);

  assert.match(http, /export function mediaManagementErrorResponse/);
  assert.match(http, /MEDIA_STATE_CONFLICT/);
  assert.match(http, /status:\s*409/);
  assert.match(assetRoute, /mediaManagementErrorResponse/);
  assert.match(jobRoute, /mediaManagementErrorResponse/);
  assert.match(retryRoute, /mediaManagementErrorResponse/);
});
