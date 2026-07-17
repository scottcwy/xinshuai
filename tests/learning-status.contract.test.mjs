import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = async (path) =>
  readFile(new URL(path, root), 'utf8').catch((error) =>
    error.code === 'ENOENT' ? '' : Promise.reject(error)
  );

test('admin settings expose editable learning status counts', async () => {
  const settings = await read('src/modules/config/settings.ts');

  assert.match(settings, /name: 'learning_status'/);
  assert.match(settings, /name: 'learning_active_count'/);
  assert.match(settings, /name: 'learning_online_count'/);
  assert.match(settings, /defaultValue: '1284'/);
  assert.match(settings, /defaultValue: '3672'/);
});

test('public config exposes only the learning status display values', async () => {
  const route = await read('src/routes/api/config/public.ts');

  assert.match(route, /'learning_active_count'/);
  assert.match(route, /'learning_online_count'/);
});

test('learning status component normalizes editable values', async () => {
  const component = await read(
    'src/components/staraigc/learning-status-card.tsx'
  );

  assert.match(component, /export function parseLearningCount/);
  assert.match(component, /Math\.max\(0/);
  assert.match(component, /Math\.trunc/);
});

test('learning status playground mounts the reusable component', async () => {
  const route = await read('src/routes/dev/learning-status.tsx');

  assert.match(route, /createFileRoute\('\/dev\/learning-status'\)/);
  assert.match(route, /LearningStatusCard/);
  assert.match(route, /usePublicConfig/);
});

test('learning status component renders an accessible realtime dashboard', async () => {
  const component = await read(
    'src/components/staraigc/learning-status-card.tsx'
  );

  assert.match(component, /AreaChart/);
  assert.match(component, /RadialBarChart/);
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /prefers-reduced-motion/);
  assert.match(component, /createLearningSignalSeries/);
  assert.match(component, /usePointerGlow/);
  assert.match(component, /highlight/);
});
