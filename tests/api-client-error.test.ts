import assert from 'node:assert/strict';
import test from 'node:test';

import {
  apiDelete,
  apiDownload,
  ApiError,
  apiGet,
} from '../src/lib/api-client';

// ---------------------------------------------------------------------------
// ApiError — contract from docs/backend/API.md
// ---------------------------------------------------------------------------

test('ApiError stores code (string), message, status, and data', () => {
  const err = new ApiError('VALIDATION_ERROR', 'Title is required', 422, {
    field: 'title',
  });
  assert.equal(err.code, 'VALIDATION_ERROR');
  assert.equal(err.message, 'Title is required');
  assert.equal(err.status, 422);
  assert.deepStrictEqual(err.data, { field: 'title' });
  assert.equal(err.name, 'ApiError');
  assert(err instanceof Error);
});

test('ApiError stores legacy numeric code (-1)', () => {
  const err = new ApiError(-1, 'Internal error', 500);
  assert.equal(err.code, -1);
  assert.equal(err.status, 500);
});

test('ApiError.isUnauthorized true for 401', () => {
  const err = new ApiError('UNAUTHORIZED', 'Not logged in', 401);
  assert.equal(err.isUnauthorized, true);
  assert.equal(err.isForbidden, false);
  assert.equal(err.isConflict, false);
});

test('ApiError.isForbidden true for 403', () => {
  const err = new ApiError('FORBIDDEN', 'No permission', 403);
  assert.equal(err.isUnauthorized, false);
  assert.equal(err.isForbidden, true);
  assert.equal(err.isConflict, false);
});

test('ApiError.isConflict true for 409', () => {
  const err = new ApiError('VERSION_CONFLICT', 'Stale version', 409);
  assert.equal(err.isUnauthorized, false);
  assert.equal(err.isForbidden, false);
  assert.equal(err.isConflict, true);
});

test('apiGet preserves HTTP status and string error code', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 'VERSION_CONFLICT',
        message: '版本已变化',
        data: { currentVersion: 3 },
      }),
      { status: 409 }
    );

  try {
    await assert.rejects(
      () => apiGet('/api/admin/site-content/home-content'),
      (error: unknown) => {
        assert(error instanceof ApiError);
        assert.equal(error.status, 409);
        assert.equal(error.code, 'VERSION_CONFLICT');
        assert.deepEqual(error.data, { currentVersion: 3 });
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('apiDelete serializes currentPassword request bodies', async () => {
  const originalFetch = globalThis.fetch;
  let request: Request | undefined;
  globalThis.fetch = async (_input, init) => {
    request = new Request('http://localhost/api/admin/roles/role-1', init);
    return new Response(JSON.stringify({ code: 0, message: 'ok', data: {} }), {
      status: 200,
    });
  };

  try {
    await apiDelete('/api/admin/roles/role-1', {
      currentPassword: 'current-password',
    });
    assert.equal(request?.method, 'DELETE');
    assert.equal(request?.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(await request?.json(), {
      currentPassword: 'current-password',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('apiDownload returns a CSV blob and its attachment filename', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('id,action\n1,audit.export\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="audit-logs.csv"',
      },
    });

  try {
    const result = await apiDownload('/api/admin/exports/audit-logs.csv');
    assert.equal(result.filename, 'audit-logs.csv');
    assert.equal(await result.blob.text(), 'id,action\n1,audit.export\n');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('apiDownload maps JSON HTTP errors to ApiError', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: 'FORBIDDEN',
        message: '没有导出权限',
        data: null,
      }),
      { status: 403 }
    );

  try {
    await assert.rejects(
      () => apiDownload('/api/admin/exports/audit-logs.csv'),
      (error: unknown) => {
        assert(error instanceof ApiError);
        assert.equal(error.status, 403);
        assert.equal(error.code, 'FORBIDDEN');
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
