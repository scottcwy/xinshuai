import assert from 'node:assert/strict';
import test from 'node:test';

import {
  errorMessage,
  isStale,
  MEDIA_JOB_STATUS_KEYS,
  numberFromRow,
  reduceStatusCounts,
  rowsOf,
  toIso,
} from '../src/modules/operations/monitoring';

test('isStale compares collected time against max age', () => {
  const now = new Date('2026-08-03T12:00:00.000Z');
  assert.equal(isStale('2026-08-03T11:59:00.000Z', 90_000, now), false);
  assert.equal(isStale('2026-08-03T11:58:00.000Z', 90_000, now), true);
  assert.equal(isStale(null, 90_000, now), true);
  assert.equal(isStale('not-a-date', 90_000, now), true);
});

test('toIso normalizes dates and rejects invalid values', () => {
  assert.equal(
    toIso(new Date('2026-08-03T12:00:00.000Z')),
    '2026-08-03T12:00:00.000Z'
  );
  assert.equal(toIso('2026-08-03T12:00:00.000Z'), '2026-08-03T12:00:00.000Z');
  assert.equal(toIso(null), null);
  assert.equal(toIso('invalid'), null);
});

test('rowsOf normalizes array and { rows } result shapes', () => {
  assert.deepEqual(rowsOf([{ count: 1 }]), [{ count: 1 }]);
  assert.deepEqual(rowsOf({ rows: [{ count: 2 }] }), [{ count: 2 }]);
  assert.deepEqual(rowsOf(null), []);
  assert.deepEqual(rowsOf({}), []);
});

test('numberFromRow reads the first finite numeric candidate key', () => {
  assert.equal(numberFromRow({ count: '3' }, ['count']), 3);
  assert.equal(
    numberFromRow({ Value: '4', value: '5' }, ['Value', 'value']),
    4
  );
  assert.equal(numberFromRow({ value: '5' }, ['Value', 'value']), 5);
  assert.equal(numberFromRow({}, ['count']), null);
  assert.equal(numberFromRow(undefined, ['count']), null);
});

test('reduceStatusCounts fills missing keys with zero and sums rows', () => {
  const rows = [
    { status: 'pending', count: 2 },
    { status: 'failed', count: '1' },
  ];
  assert.deepEqual(reduceStatusCounts(rows, MEDIA_JOB_STATUS_KEYS), {
    pending: 2,
    running: 0,
    succeeded: 0,
    failed: 1,
  });
  assert.deepEqual(reduceStatusCounts([], MEDIA_JOB_STATUS_KEYS), {
    pending: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
  });
});

test('errorMessage sanitizes unknown failures', () => {
  assert.equal(errorMessage(new Error('boom')), 'boom');
  assert.equal(errorMessage('boom'), 'boom');
  assert.equal(errorMessage(undefined, 'fallback'), 'fallback');
  assert.equal(errorMessage(null, 'fallback'), 'fallback');
});
