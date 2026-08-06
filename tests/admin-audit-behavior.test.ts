import assert from 'node:assert/strict';
import test from 'node:test';

import { buildAuditQuery } from '../src/routes/admin/audit-log';

test('audit query serializes canonical action and resource filters', () => {
  const url = new URL(
    buildAuditQuery(
      {
        action: 'role.created',
        resourceType: 'role',
        resourceId: '',
        actorId: '',
        from: '',
        to: '',
      },
      { page: 1, pageSize: 20 }
    ),
    'http://localhost'
  );

  assert.equal(url.pathname, '/api/admin/audit-logs');
  assert.equal(url.searchParams.get('action'), 'role.created');
  assert.equal(url.searchParams.get('resourceType'), 'role');
  assert.equal(url.searchParams.get('page'), '1');
  assert.equal(url.searchParams.get('pageSize'), '20');
  assert.equal(url.searchParams.has('操作'), false);
  assert.equal(url.searchParams.has('对象'), false);
});
