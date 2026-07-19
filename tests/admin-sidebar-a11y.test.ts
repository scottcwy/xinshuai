import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('collapsible sidebar groups expose a stable controlled submenu', async () => {
  const sidebar = await readFile(
    new URL('../src/components/app-sidebar.tsx', import.meta.url),
    'utf8'
  );

  assert.match(sidebar, /aria-controls=\{submenuId\}/);
  assert.match(sidebar, /id=\{submenuId\}/);
  assert.match(sidebar, /hidden=\{!open\}/);
  assert.match(sidebar, /aria-expanded=\{open\}/);
  assert.ok((sidebar.match(/aria-current/g) ?? []).length >= 3);
  assert.match(sidebar, /const \{ isMobile, setOpenMobile \} = useSidebar\(\)/);
  assert.match(sidebar, /if \(isMobile\) setOpenMobile\(false\)/);
  assert.ok(
    (sidebar.match(/onClick=\{handleInternalNavigation\}/g) ?? []).length >= 4
  );
  assert.match(sidebar, /min-h-11 sm:min-h-8/);
  assert.match(sidebar, /min-h-11 sm:min-h-7/);
});
