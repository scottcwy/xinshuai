import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('academy courses use a responsive horizontal grid', async () => {
  const styles = await readFile(
    new URL('src/styles/globals.css', root),
    'utf8'
  );

  assert.match(
    styles,
    /\.staraigc-course-list\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s
  );
  assert.match(
    styles,
    /@media \(max-width:\s*991px\)\s*\{[\s\S]*?\.staraigc-course-list\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/
  );
  assert.match(
    styles,
    /@media \(max-width:\s*767px\)\s*\{[\s\S]*?\.staraigc-course-list\s*\{[^}]*grid-template-columns:\s*1fr/
  );
  assert.match(
    styles,
    /\.staraigc-course-list article\s*\{[^}]*grid-template-columns:\s*1fr/s
  );
});

test('academy content does not use decorative bottom separators', async () => {
  const styles = await readFile(
    new URL('src/styles/globals.css', root),
    'utf8'
  );

  assert.doesNotMatch(
    styles,
    /\.staraigc-academy-intro\s*\{[^}]*border-bottom:/s
  );
  assert.doesNotMatch(
    styles,
    /\.staraigc-course-list article\s*\{[^}]*border-bottom:/s
  );
});
