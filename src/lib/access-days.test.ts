import assert from 'node:assert/strict';
import test from 'node:test';

import { isValidAccessDays, MAX_ACCESS_DAYS } from './access-days';

test('accepts bounded access days and rejects unsafe integers', () => {
  assert.equal(isValidAccessDays(1), true);
  assert.equal(isValidAccessDays(MAX_ACCESS_DAYS), true);
  assert.equal(isValidAccessDays(0), false);
  assert.equal(isValidAccessDays(MAX_ACCESS_DAYS + 1), false);
  assert.equal(isValidAccessDays(Number.MAX_SAFE_INTEGER), false);
});
