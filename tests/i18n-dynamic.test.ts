/**
 * Pure-function coverage for the dynamic i18n lookup.
 *
 * `tDynamic` is used by public blocks (features/FAQ) and the settings tickets
 * page; it was the only untested export in src/core/i18n.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { tDynamic } from '../src/core/i18n/dynamic';

test('tDynamic returns the compiled message for known keys', () => {
  const value = tDynamic('common.sign.sign_in_title');
  assert.equal(typeof value, 'string');
  assert.ok(value.length > 0);
});

test('tDynamic falls back to the key for unknown or malformed keys', () => {
  assert.equal(tDynamic('no.such.key'), 'no.such.key');
  assert.equal(tDynamic(''), '');
  assert.equal(tDynamic('common.sign.'), 'common.sign.');
});
