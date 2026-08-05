import assert from 'node:assert/strict';
import test from 'node:test';

import { changedFields, sameStringSet } from '../src/lib/form-utils';

test('changedFields returns only actual scalar changes', () => {
  const before = { title: '旧标题', sortOrder: 1, isRequired: true };
  const after = { title: '新标题', sortOrder: 1, isRequired: false };

  assert.deepEqual(changedFields(before, after), {
    title: '新标题',
    isRequired: false,
  });
});

test('sameStringSet ignores order and duplicate values', () => {
  assert.equal(
    sameStringSet(['role-b', 'role-a', 'role-a'], ['role-a', 'role-b']),
    true
  );
  assert.equal(sameStringSet(['role-a'], ['role-b']), false);
});
