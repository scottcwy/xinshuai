import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import * as content from './content';

const root = new URL('../../../', import.meta.url);

describe('header dropdown menu', () => {
  it('contains the four requested destinations in order', () => {
    assert.deepEqual((content as Record<string, unknown>).headerMenuItems, [
      { label: 'TV', href: '/portfolio' },
      { label: 'AIGC', href: '/academy' },
      { label: '学员', href: '/team' },
      { label: '联系我们', href: '/contact' },
    ]);
  });
});

describe('hero image rendering', () => {
  it('renders the published hero image with a reserved aspect ratio and a glow-only fallback', async () => {
    const source = await readFile(
      new URL('src/blocks/staraigc/navigation-hero.tsx', root),
      'utf8'
    );

    assert.match(source, /content\.image \? \(/);
    assert.match(source, /src=\{content\.image\.url\}/);
    assert.match(source, /aspectRatio: '16 \/ 9'/);
    assert.match(source, /className="size-full object-cover"/);
    assert.match(source, /loading="lazy"/);
  });
});
