import assert from 'node:assert/strict';
import test from 'node:test';

import { verifyCurrentPassword } from '../../src/core/auth/security.ts';

test('current password verification requires a non-empty password', async () => {
  await assert.rejects(
    () => verifyCurrentPassword({ headers: new Headers() }, ''),
    (error) => error.code === 'PASSWORD_REQUIRED'
  );
});
