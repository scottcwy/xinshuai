import assert from 'node:assert/strict';
import test from 'node:test';

import { getSettingGroups, getSettings } from '../src/modules/config/settings';

test('learning status settings use numeric fields with stable defaults', () => {
  const group = getSettingGroups().find(
    (candidate) => candidate.name === 'learning_status'
  );
  const settings = getSettings().filter(
    (setting) => setting.group === 'learning_status'
  );

  assert.equal(group?.tab, 'general');
  assert.deepEqual(
    settings.map(({ name, type, defaultValue }) => ({
      name,
      type,
      defaultValue,
    })),
    [
      {
        name: 'learning_active_count',
        type: 'number',
        defaultValue: '1284',
      },
      {
        name: 'learning_online_count',
        type: 'number',
        defaultValue: '3672',
      },
    ]
  );
});

test('editable learning counts are normalized to non-negative integers', async () => {
  const module =
    await import('../src/components/staraigc/learning-status-card').catch(
      () => null
    );

  assert.ok(module, 'learning status component module should exist');
  assert.equal(module.parseLearningCount('1284'), 1284);
  assert.equal(module.parseLearningCount('42.9'), 42);
  assert.equal(module.parseLearningCount('-7'), 0);
  assert.equal(module.parseLearningCount('not-a-number', 12), 12);
  assert.equal(module.calculateLearningShare(1284, 3672), 34.967320261437905);
  assert.equal(module.calculateLearningShare(10, 0), 0);
  assert.equal(module.calculateLearningShare(150, 100), 100);
});
