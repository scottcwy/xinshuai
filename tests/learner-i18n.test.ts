import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('learner translations', () => {
  it('keeps the learner key set aligned in English and Chinese', () => {
    const en = JSON.parse(read('messages/en.json')) as Record<string, string>;
    const zh = JSON.parse(read('messages/zh.json')) as Record<string, string>;
    const enKeys = Object.keys(en)
      .filter((key) => key.startsWith('learner.'))
      .sort();
    const zhKeys = Object.keys(zh)
      .filter((key) => key.startsWith('learner.'))
      .sort();
    assert.ok(enKeys.length >= 20);
    assert.deepEqual(enKeys, zhKeys);
  });

  it('uses compiled learner messages in the shell and course home', () => {
    const source = `${read('src/components/learner/learner-shell.tsx')}\n${read(
      'src/routes/learn/index.tsx'
    )}`;
    assert.match(source, /m\['learner\.nav\.my_learning'\]\(\)/);
    assert.match(source, /m\['learner\.home\.title'\]\(\)/);
  });
});
