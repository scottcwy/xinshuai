import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function read(relativePath) {
  return readFile(new URL(relativePath, root), 'utf8');
}

test('homepage feature surfaces reveal the shared orb background', async () => {
  const sections = await read('src/blocks/staraigc/company-sections.tsx');

  assert.match(
    sections,
    /staraigc-section border-y border-white\/8 bg-transparent/
  );
  assert.match(sections, /border border-white\/10 bg-transparent p-7/);
  assert.doesNotMatch(sections, /bg-\[#0c0913\]\/78|bg-\[#100d18\]/);
});

test('the globally reused contact CTA has a transparent ruled surface', async () => {
  const [styles, publicShell] = await Promise.all([
    read('src/styles/globals.css'),
    read('src/blocks/staraigc/public-shell.tsx'),
  ]);

  assert.match(publicShell, /cta=\{<ContactCTA \/>\}/);
  assert.match(
    styles,
    /\.staraigc-cta-card\s*\{[^}]*border-block:[^}]*background:\s*transparent;[^}]*padding:\s*0;/s
  );
  assert.match(
    styles,
    /\.staraigc-cta-inner\s*\{[^}]*background:\s*transparent;/s
  );
  assert.doesNotMatch(styles, /\.staraigc-cta-card::before/);
});
