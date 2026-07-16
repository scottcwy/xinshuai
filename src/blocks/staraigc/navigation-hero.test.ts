import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import * as content from './content';

describe('header dropdown menu', () => {
  it('contains the four requested destinations in order', () => {
    assert.deepEqual((content as Record<string, unknown>).headerMenuItems, [
      { label: '案例', href: '/portfolio' },
      { label: 'AIGC', href: '/academy' },
      { label: '学员', href: '/team' },
      { label: '联系我们', href: '/contact' },
    ]);
  });
});
