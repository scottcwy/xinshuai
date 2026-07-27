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

test('public config uses a server function with an explicit safe projection', async () => {
  const [hook, service] = await Promise.all([
    read('src/hooks/use-public-config.ts'),
    read('src/modules/config/service.ts'),
  ]);
  const projection = service.match(
    /const PUBLIC_CONFIG_KEYS = \[([\s\S]*?)\] as const/
  )?.[1];

  assert.match(hook, /createServerFn/);
  assert.ok(projection);
  assert.match(projection, /'learning_active_count'/);
  assert.match(projection, /'learning_online_count'/);
  assert.doesNotMatch(hook, /\/api\/config\/public/);
  assert.doesNotMatch(
    projection,
    /'google_client_secret'|'github_client_secret'|'auth_secret'/
  );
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
  assert.doesNotMatch(component, /usePointerGlow|motion-pointer-[xy]/);
});

test('learning status card omits the public config footer and sync status row', async () => {
  const component = await read(
    'src/components/staraigc/learning-status-card.tsx'
  );
  const playground = await read('src/routes/dev/learning-status.tsx');

  assert.doesNotMatch(component, /<footer\b/);
  assert.doesNotMatch(component, /copy\.footer|copy\.syncLabel/);
  assert.doesNotMatch(playground, /syncLabel:|footer:/);
});

test('homepage learning status uses a macOS-style glass window frame', async () => {
  const [block, styles] = await Promise.all([
    read('src/blocks/staraigc/learning-status.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(block, /staraigc-learning-window/);
  assert.match(block, /\['close', 'minimize', 'maximize'\]/);
  assert.match(block, /staraigc-learning-window__control/);
  assert.match(block, /staraigc-learning-window__panel/);
  assert.match(block, /bg-\[var\(--staraigc-learning-surface\)\]/);
  assert.match(
    styles,
    /\.staraigc-learning-window\s*\{[^}]*backdrop-filter:\s*blur\(/s
  );
  assert.match(
    styles,
    /\.staraigc-learning-window__chrome\s*\{[^}]*background:/s
  );
  const chromeRule = styles.match(
    /\.staraigc-learning-window__chrome\s*\{([^}]*)\}/s
  )?.[1];
  assert.ok(chromeRule);
  assert.doesNotMatch(chromeRule, /border-bottom:/);
  assert.match(chromeRule, /background:\s*var\(--staraigc-learning-surface\)/);
  assert.match(
    styles,
    /\.staraigc-learning-window__control\[data-control='close'\]/
  );
});

test('learning status glass removes top lighting and excessive separators', async () => {
  const component = await read(
    'src/components/staraigc/learning-status-card.tsx'
  );

  assert.doesNotMatch(component, /h-44 bg-\[radial-gradient/);
  assert.doesNotMatch(component, /top-px z-1 h-px bg-linear-to-r/);
  assert.doesNotMatch(component, /h-20 rounded-\[50%\]/);
  assert.doesNotMatch(component, /h-72 bg-\[linear-gradient/);
  assert.doesNotMatch(component, /inset-x-6 top-0 h-px/);
  assert.doesNotMatch(component, /circle_at_15%_0%/);
  assert.doesNotMatch(component, /border-b border-white\/8/);
  assert.doesNotMatch(component, /border-t border-white\/8|sm:border-l/);
});

test('learning status metrics use evenly spaced glass tiles', async () => {
  const component = await read(
    'src/components/staraigc/learning-status-card.tsx'
  );

  assert.match(
    component,
    /grid gap-3 px-5 pb-5[^"']*sm:grid-cols-2[^"']*xl:grid-cols-4/
  );
  assert.match(
    component,
    /rounded-lg bg-white\/\[0\.045\][^"']*ring-1 ring-white\/10[^"']*backdrop-blur-md/
  );
  assert.doesNotMatch(component, /\bhighlight\b/);
});

test('homepage dashboard names its four product metrics', async () => {
  const block = await read('src/blocks/staraigc/learning-status.tsx');

  for (const label of ['用户', '视频量', '学院', '工作流']) {
    assert.match(block, new RegExp(label));
  }
});

test('homepage dashboard has a purple ambient glow behind the window', async () => {
  const [block, styles] = await Promise.all([
    read('src/blocks/staraigc/learning-status.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(block, /staraigc-learning-window__glow/);
  assert.match(
    styles,
    /\.staraigc-learning-window__glow\s*\{[^}]*background:\s*radial-gradient\([^}]*rgba\(126, 76, 255/s
  );
});
