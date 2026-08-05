/**
 * Frozen backend response contract — stage 0.
 *
 * Exercises the real respData / respErr / respPage / respJson helpers from
 * src/lib/resp.ts.  Every assertion here is derived from the frozen spec at
 * docs/backend/API.md "通用契约" section.
 *
 * These tests are expected to FAIL — the current implementation has no
 * stable string error codes, no HTTP status mapping for 401/403/404/409/400/422,
 * and no pagination envelope with page/pageSize fields.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parsePageParams,
  respData,
  respErr,
  respErrorFromUnknown,
  respJson,
  respOk,
  respPage,
} from '../../src/lib/resp.ts';

// ---------------------------------------------------------------------------
// Success envelope
// ---------------------------------------------------------------------------

test('respData returns {code:0, message:"ok", data:{...}}', async () => {
  const res = respData({ name: 'test' });
  const body = await res.json();

  assert.equal(body.code, 0);
  assert.equal(body.message, 'ok');
  assert.deepEqual(body.data, { name: 'test' });
});

test('respOk returns the uniform success envelope', async () => {
  const res = respOk();
  const body = await res.json();

  assert.equal(body.code, 0);
  assert.equal(body.message, 'ok');
  assert.deepEqual(body.data, {});
});

test('respData preserves extra ResponseInit (status)', async () => {
  const res = respData({}, { status: 201 });
  assert.equal(res.status, 201);
});

// ---------------------------------------------------------------------------
// Failure envelope — stable string error code, data:null
// ---------------------------------------------------------------------------

test('respErr returns stable string error code and data:null (spec)', async () => {
  const res = respErr('UNAUTHORIZED');
  const body = await res.json();

  assert.equal(typeof body.code, 'string', 'error code must be a string');
  assert.equal(body.code, 'UNAUTHORIZED');
  assert.equal(body.data, null, 'failure must set data to null');
});

test('respErr maps well-known codes to distinct string values', async () => {
  const codes = [
    'UNAUTHORIZED',
    'FORBIDDEN',
    'NOT_FOUND',
    'VERSION_CONFLICT',
    'VALIDATION_ERROR',
    'UNPROCESSABLE_ENTITY',
  ];

  for (const code of codes) {
    const res = respErr(code);
    const body = await res.json();

    assert.equal(body.code, code, `code should be "${code}"`);
    assert.equal(body.data, null, `failure for "${code}" must have data:null`);
  }
});

// ---------------------------------------------------------------------------
// HTTP status mapping
// ---------------------------------------------------------------------------

test('respErr uses correct HTTP status for 401 errors', async () => {
  const res = respErr('UNAUTHORIZED');
  assert.equal(res.status, 401);
});

test('respErr uses correct HTTP status for 403 errors', async () => {
  const res = respErr('FORBIDDEN');
  assert.equal(res.status, 403);
});

test('respErr uses correct HTTP status for 404 errors', async () => {
  const res = respErr('NOT_FOUND');
  assert.equal(res.status, 404);
});

test('respErr uses correct HTTP status for 409 errors', async () => {
  const res = respErr('VERSION_CONFLICT');
  assert.equal(res.status, 409);
});

test('respErr maps media storage cleanup failures to retryable 503', async () => {
  const response = respErr('MEDIA_STORAGE_CLEANUP_FAILED');
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.code, 'MEDIA_STORAGE_CLEANUP_FAILED');
  assert.equal(body.message, '媒体对象清理失败，请重试删除');
});

test('respErr uses correct HTTP status for 400 errors', async () => {
  const res = respErr('VALIDATION_ERROR');
  assert.equal(res.status, 400);
});

test('respErr uses correct HTTP status for 422 errors', async () => {
  const res = respErr('UNPROCESSABLE_ENTITY');
  assert.equal(res.status, 422);
});

test('respErr uses a client-error status for unknown validation codes', async () => {
  const res = respErr('SOME_RANDOM_CODE');
  assert.equal(res.status, 400);
});

test('respErr maps security and RBAC error codes to stable HTTP statuses', () => {
  assert.equal(respErr('PASSWORD_REQUIRED').status, 400);
  assert.equal(respErr('INVALID_PASSWORD').status, 403);
  assert.equal(respErr('CSRF_ORIGIN_MISMATCH').status, 403);
  assert.equal(respErr('LAST_ADMIN_REQUIRED').status, 409);
  assert.equal(respErr('SYSTEM_ROLE_IMMUTABLE').status, 409);
  assert.equal(respErr('ROLE_NOT_FOUND').status, 404);
  assert.equal(respErr('PERMISSION_NOT_FOUND').status, 404);
});

test('respErr maps submission and course-access error codes to stable HTTP statuses', () => {
  assert.equal(respErr('COURSE_ACCESS_REQUIRED').status, 403);
  assert.equal(respErr('SUBMISSION_ATTACHMENT_NOT_OWNED').status, 403);
  assert.equal(respErr('ASSIGNMENT_NOT_FOUND').status, 404);
  assert.equal(respErr('SUBMISSION_NOT_FOUND').status, 404);
  assert.equal(respErr('FREE_COURSE_REVIEW_FORBIDDEN').status, 409);
  assert.equal(respErr('SUBMISSION_STATE_CONFLICT').status, 409);
  assert.equal(respErr('SUBMISSION_REVIEW_INVALID').status, 400);
});

test('unknown exceptions are hidden while coded errors preserve their contract', async () => {
  const unknown = respErrorFromUnknown(new Error('database connection leaked'));
  assert.equal(unknown.status, 500);
  assert.deepEqual(await unknown.json(), {
    code: 'INTERNAL_ERROR',
    message: '服务器内部错误',
    data: null,
  });

  const coded = Object.assign(new Error('无权访问'), { code: 'FORBIDDEN' });
  const response = respErrorFromUnknown(coded);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'FORBIDDEN');
});

// ---------------------------------------------------------------------------
// Pagination envelope
// ---------------------------------------------------------------------------

test('respPage returns {items, total, page, pageSize} with defaults', async () => {
  const items = [{ id: 1 }, { id: 2 }];
  const res = respPage(items, 42);
  const body = await res.json();

  assert.equal(body.code, 0);
  assert.deepEqual(body.data.items, items);
  assert.equal(body.data.total, 42);
  assert.equal(body.data.page, 1);
  assert.equal(body.data.pageSize, 20);
});

test('respPage allows custom page and pageSize', async () => {
  const res = respPage([], 0, 3, 50);
  const body = await res.json();

  assert.equal(body.data.page, 3);
  assert.equal(body.data.pageSize, 50);
});

test('respPage clamps pageSize to 100 max', async () => {
  const res = respPage([], 0, 1, 500);
  const body = await res.json();

  assert.equal(body.data.pageSize, 100);
});

test('respPage clamps page to at least 1', async () => {
  const res = respPage([], 0, -5, 20);
  const body = await res.json();

  assert.equal(body.data.page, 1);
});

test('respPage preserves extra ResponseInit (status)', async () => {
  const res = respPage([], 0, 1, 20, { status: 206 });
  assert.equal(res.status, 206);
});

test('parsePageParams applies frozen defaults and max page size', () => {
  assert.deepEqual(parsePageParams(new URLSearchParams()), {
    page: 1,
    pageSize: 20,
    offset: 0,
  });
  assert.deepEqual(
    parsePageParams(new URLSearchParams('page=3&pageSize=500')),
    { page: 3, pageSize: 100, offset: 200 }
  );
  assert.deepEqual(parsePageParams(new URLSearchParams('page=-2&pageSize=0')), {
    page: 1,
    pageSize: 20,
    offset: 0,
  });
});

// ---------------------------------------------------------------------------
// respJson continuity — existing behavior must not regress
// ---------------------------------------------------------------------------

test('respJson still works as a generic builder', async () => {
  const res = respJson(0, 'ok', { custom: true });
  const body = await res.json();

  assert.equal(body.code, 0);
  assert.deepEqual(body.data, { custom: true });
});
