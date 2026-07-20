import assert from 'node:assert/strict';
import test from 'node:test';

import { validateDateRange } from '../src/lib/admin-filters';

test('date filters reject an end before the start', () => {
  assert.equal(
    validateDateRange('2026-07-19T12:00', '2026-07-19T11:00'),
    '开始时间不能晚于结束时间'
  );
  assert.equal(
    validateDateRange('2026-07-19T11:00', '2026-07-19T12:00'),
    undefined
  );
});

test('date filters expose malformed values instead of silently dropping them', () => {
  assert.equal(
    validateDateRange('not-a-date', '2026-07-19T12:00'),
    '日期格式无效'
  );
  assert.equal(validateDateRange('', '2026-07-19T12:00'), undefined);
});
