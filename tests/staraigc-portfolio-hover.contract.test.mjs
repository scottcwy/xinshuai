import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('portfolio cards use a restrained hover treatment across input modes', async () => {
  const styles = await readFile(
    new URL('src/styles/globals.css', root),
    'utf8'
  );

  assert.match(styles, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(
    styles,
    /\.staraigc-portfolio-grid a:focus-visible \.staraigc-media/
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-grid a:active\s*\{[^}]*translateY\(-1px\)/s
  );
  const portfolioRules = styles.slice(
    styles.indexOf('.staraigc-portfolio-grid'),
    styles.indexOf('.staraigc-pagination')
  );
  assert.doesNotMatch(portfolioRules, /translateY\(-8px\)/);
  assert.doesNotMatch(
    portfolioRules,
    /box-shadow:\s*0 8px 0 rgba\(105, 108, 224/
  );
});
