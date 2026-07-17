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

test('learning signal series stays deterministic and within current totals', async () => {
  const module =
    await import('../src/components/staraigc/learning-status-card').catch(
      () => null
    );

  assert.ok(module, 'learning status component module should exist');

  const series = module.createLearningSignalSeries(1284, 3672);

  assert.equal(series.length, 12);
  assert.deepEqual(series, module.createLearningSignalSeries(1284, 3672));
  assert.ok(series.every((point) => point.online === 3672));
  assert.ok(
    series.every((point) => point.active >= 0 && point.active <= point.online)
  );
  assert.deepEqual(module.createLearningSignalSeries(20, 10), [
    { tick: '00', active: 10, online: 10 },
    { tick: '05', active: 10, online: 10 },
    { tick: '10', active: 10, online: 10 },
    { tick: '15', active: 10, online: 10 },
    { tick: '20', active: 10, online: 10 },
    { tick: '25', active: 10, online: 10 },
    { tick: '30', active: 10, online: 10 },
    { tick: '35', active: 10, online: 10 },
    { tick: '40', active: 10, online: 10 },
    { tick: '45', active: 10, online: 10 },
    { tick: '50', active: 10, online: 10 },
    { tick: '55', active: 10, online: 10 },
  ]);
});
