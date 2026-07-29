import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = async (path) =>
  readFile(new URL(path, root), 'utf8').catch((error) =>
    error.code === 'ENOENT' ? '' : Promise.reject(error)
  );

test('admin settings do not expose placeholder learning status counts', async () => {
  const settings = await read('src/modules/config/settings.ts');

  assert.doesNotMatch(settings, /name: 'learning_status'/);
  assert.doesNotMatch(settings, /name: 'learning_active_count'/);
  assert.doesNotMatch(settings, /name: 'learning_online_count'/);
});

test('public runtime config replaces the deleted legacy config endpoint', async () => {
  const [hook, route, service] = await Promise.all([
    read('src/hooks/use-public-config.ts'),
    read('src/routes/api/public/runtime-config.ts'),
    read('src/modules/config/service.ts'),
  ]);
  assert.match(hook, /\/api\/public\/runtime-config/);
  assert.doesNotMatch(hook, /\/api\/config\/public/);
  assert.match(route, /getPublicRuntimeConfigs/);
  assert.match(service, /PUBLIC_RUNTIME_CONFIG_KEYS/);
  assert.doesNotMatch(route, /getAllConfigs/);
});

test('homepage learning status reads admin-published numbers only', async () => {
  const [landing, block] = await Promise.all([
    read('src/blocks/staraigc/landing.tsx'),
    read('src/blocks/staraigc/learning-status.tsx'),
  ]);

  // Mounted on the landing page, driven by the published site config —
  // never by hardcoded placeholder numbers or the deleted legacy endpoint.
  assert.match(
    landing,
    /<LearningStatusSection copy=\{home\.data\.learning\}\s*\/>/
  );
  assert.match(block, /usePublicSiteConfig/);
  assert.match(block, /learningOnlineCount/);
  assert.match(block, /learningActiveCount/);
  // Hidden until the admin publishes a non-zero online count.
  assert.match(block, /online <= 0/);
  assert.doesNotMatch(block, /1284|3672|\/api\/config\/public/);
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
  assert.doesNotMatch(route, /usePublicConfig|\/api\/config\/public/);
  assert.match(route, /activeInput/);
  assert.match(route, /onlineInput/);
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
