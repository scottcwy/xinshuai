import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isSafeMutationOrigin,
  requireSafeMutationOrigin,
} from '../../src/lib/request-security.ts';

test('same-origin mutation is accepted', () => {
  const request = new Request('https://app.example.test/api/admin/courses', {
    method: 'POST',
    headers: { Origin: 'https://app.example.test' },
  });

  assert.equal(isSafeMutationOrigin(request, 'https://app.example.test'), true);
  assert.doesNotThrow(() =>
    requireSafeMutationOrigin(request, 'https://app.example.test')
  );
});

test('cross-origin mutation is rejected', () => {
  const request = new Request('https://app.example.test/api/admin/courses', {
    method: 'POST',
    headers: { Origin: 'https://evil.example.test' },
  });

  assert.equal(
    isSafeMutationOrigin(request, 'https://app.example.test'),
    false
  );
  assert.throws(
    () => requireSafeMutationOrigin(request, 'https://app.example.test'),
    (error) => error.code === 'CSRF_ORIGIN_MISMATCH'
  );
});

test('missing origin is rejected for mutations', () => {
  const request = new Request('https://app.example.test/api/admin/courses', {
    method: 'PATCH',
  });

  assert.equal(
    isSafeMutationOrigin(request, 'https://app.example.test'),
    false
  );
});

test('safe methods do not require an origin', () => {
  const request = new Request('https://app.example.test/api/public/courses', {
    method: 'GET',
  });

  assert.equal(isSafeMutationOrigin(request, 'https://app.example.test'), true);
});
