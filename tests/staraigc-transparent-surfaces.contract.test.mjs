import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function read(relativePath) {
  return readFile(new URL(relativePath, root), 'utf8');
}

test('shared glass surfaces use a tinted Apple-style material', async () => {
  const styles = await read('src/styles/globals.css');

  assert.match(styles, /--staraigc-surface:\s*rgba\(14, 11, 24, 0\.58\)/);
  assert.match(
    styles,
    /\.staraigc-glass\s*\{[^}]*background:\s*linear-gradient\([^}]*var\(--staraigc-surface\)/s
  );
  assert.match(
    styles,
    /\.staraigc-glass\s*\{[^}]*backdrop-filter:\s*blur\(35px\) saturate\(150%\)/s
  );
  assert.match(
    styles,
    /\.staraigc-glass\s*\{[^}]*box-shadow:\s*inset 0 1px 0 rgba\(255, 255, 255, 0\.18\)/s
  );
});

test('homepage cards and case rows opt into the shared glass material', async () => {
  const sections = await read('src/blocks/staraigc/company-sections.tsx');

  assert.match(sections, /staraigc-glass group flex min-h-\[360px\]/);
  assert.match(sections, /staraigc-glass group grid gap-5 p-6/);
  assert.doesNotMatch(sections, /border border-white\/10 bg-transparent p-7/);
});

test('homepage FAQ reuses the shared glass material instead of a parallel blur recipe', async () => {
  const [faq, styles] = await Promise.all([
    read('src/blocks/staraigc/faq.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(faq, /className="staraigc-glass staraigc-faq-item"/);
  assert.doesNotMatch(styles, /\.staraigc-faq-item\s*\{[^}]*backdrop-filter:/s);
});

test('the globally reused contact CTA uses the shared glass material', async () => {
  const [styles, conversion, publicShell] = await Promise.all([
    read('src/styles/globals.css'),
    read('src/blocks/staraigc/conversion.tsx'),
    read('src/blocks/staraigc/public-shell.tsx'),
  ]);

  assert.match(publicShell, /cta=\{<ContactCTA \/>\}/);
  assert.match(conversion, /staraigc-glass staraigc-cta-card/);
  assert.match(
    styles,
    /\.staraigc-cta-card\s*\{[^}]*overflow:\s*hidden;[^}]*padding:\s*0;/s
  );
});

test('contact CTA carries a reduced-motion-safe rotating edge halo', async () => {
  const [styles, conversion] = await Promise.all([
    read('src/styles/globals.css'),
    read('src/blocks/staraigc/conversion.tsx'),
  ]);

  assert.match(conversion, /staraigc-cta-inner[^"']*relative[^"']*z-10/);
  assert.match(styles, /@keyframes staraigc-cta-edge-halo/);
  assert.match(
    styles,
    /\.staraigc-cta-card::before\s*\{[^}]*conic-gradient\([^}]*animation:\s*staraigc-cta-edge-halo 4s linear infinite/s
  );
  assert.match(
    styles,
    /\.staraigc-cta-card::before\s*\{[^}]*padding:\s*2px[^}]*-webkit-mask:[^}]*-webkit-mask-composite:\s*xor;[^}]*mask-composite:\s*exclude;/s
  );
  assert.doesNotMatch(styles, /\.staraigc-cta-card::after\s*\{/);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.staraigc-cta-card::before\s*\{[^}]*animation:\s*none/s
  );
});
