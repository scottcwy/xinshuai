import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseHiddenColumnIds,
  serializeHiddenColumnIds,
} from '../src/lib/table-preferences';

test('column preferences keep only known hidden columns', () => {
  assert.deepEqual(
    parseHiddenColumnIds(JSON.stringify(['email', 'stale', 'email', 42]), [
      'name',
      'email',
      'createdAt',
    ]),
    ['email']
  );
  assert.deepEqual(
    parseHiddenColumnIds(JSON.stringify(['name', 'email']), ['name', 'email']),
    ['email']
  );
});

test('column preferences recover from malformed storage and serialize stably', () => {
  assert.deepEqual(parseHiddenColumnIds('{broken', ['name']), []);
  assert.deepEqual(
    parseHiddenColumnIds(JSON.stringify({ email: false }), ['email']),
    []
  );
  assert.equal(
    serializeHiddenColumnIds(['createdAt', 'email', 'createdAt']),
    '["createdAt","email"]'
  );
});
