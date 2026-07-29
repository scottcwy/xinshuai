import assert from 'node:assert/strict';
import test from 'node:test';

import { isDatabaseUniqueConflict } from './database-errors';

test('recognizes a PostgreSQL unique violation wrapped by Drizzle', () => {
  const error = new Error('query failed', {
    cause: Object.assign(new Error('duplicate key value'), {
      code: '23505',
      constraint: 'uq_course_order_external_trade',
    }),
  });

  assert.equal(
    isDatabaseUniqueConflict(error, 'uq_course_order_external_trade'),
    true
  );
  assert.equal(
    isDatabaseUniqueConflict(error, 'uq_submission_assignment_user_attempt'),
    false
  );
});

test('recognizes a SQLite unique violation by any accepted marker', () => {
  const error = new Error('query failed', {
    cause: new Error(
      'UNIQUE constraint failed: submission_attachment.asset_id'
    ),
  });

  assert.equal(
    isDatabaseUniqueConflict(error, [
      'uq_submission_attachment_asset',
      /submission_attachment\.asset_id/,
    ]),
    true
  );
});
