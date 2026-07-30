import assert from 'node:assert/strict';
import test from 'node:test';

import { apiRouteErrorResponse } from '../../src/lib/api-routing.ts';

async function json(response) {
  return response.json();
}

test('unknown JSON API routes return the standard 404 envelope', async () => {
  const response = apiRouteErrorResponse({ method: 'GET' });

  assert.equal(response.status, 404);
  assert.deepEqual(await json(response), {
    code: 'NOT_FOUND',
    message: '资源不存在',
    data: null,
  });
});

test('known JSON API routes reject unsupported methods with 405 and Allow', async () => {
  const response = apiRouteErrorResponse({
    method: 'GET',
    handlers: { POST: () => undefined },
  });

  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'POST');
  assert.deepEqual(await json(response), {
    code: 'METHOD_NOT_ALLOWED',
    message: '请求方法不被允许',
    data: null,
  });
});

test('HEAD is allowed when a route exposes GET', () => {
  const response = apiRouteErrorResponse({
    method: 'HEAD',
    handlers: { GET: () => undefined },
  });

  assert.equal(response, null);
});
