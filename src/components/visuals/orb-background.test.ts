import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  advanceOrbTime,
  createSeededRandom,
  createStars,
  DEFAULT_ORB_BACKGROUND_PROPS,
  resolveOrbRotation,
  resolveOrbTime,
} from './orb-background';

describe('OrbBackground defaults', () => {
  it('keeps the reference animation defaults', () => {
    assert.deepEqual(DEFAULT_ORB_BACKGROUND_PROPS, {
      speed: 1,
      rotationSpeed: 1,
      hoverIntensity: 0.2,
      showStars: true,
      starCount: 160,
      starSpeed: 1,
      blurStrength: 32,
      interactive: false,
      reducedMotion: false,
    });
  });
});

describe('createStars', () => {
  it('creates deterministic reference-shaped particles', () => {
    const first = createStars(3, 800, 600, 7);
    const second = createStars(3, 800, 600, 7);

    assert.deepEqual(first, second);
    assert.equal(first.length, 3);
    for (const star of first) {
      assert.ok(star.x >= 0 && star.x <= 800);
      assert.ok(star.y >= 0 && star.y <= 600);
      assert.ok(star.radius >= 0.3 && star.radius <= 1.4);
    }
  });
});

describe('createSeededRandom', () => {
  it('returns a repeatable value sequence', () => {
    const a = createSeededRandom(12);
    const b = createSeededRandom(12);

    assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  });
});

describe('advanceOrbTime', () => {
  it('advances elapsed shader time while motion is enabled', () => {
    assert.equal(advanceOrbTime(1.2, 0.3, false), 1.5);
  });

  it('freezes elapsed shader time while reduced motion is enabled', () => {
    assert.equal(advanceOrbTime(1.2, 0.3, true), 1.2);
  });
});

describe('resolveOrbTime', () => {
  it('pins the shader to a configured visual phase', () => {
    assert.equal(resolveOrbTime(7.5, 0.3, false, 2.1), 2.1);
  });

  it('keeps normal time progression when no phase is pinned', () => {
    assert.equal(resolveOrbTime(1.2, 0.3, false), 1.5);
  });
});

describe('resolveOrbRotation', () => {
  it('pins rotation to the configured shader phase', () => {
    assert.equal(resolveOrbRotation(1.4, 0.3, false, 1, 2.1), 0.63);
  });

  it('keeps normal rotation when no phase is pinned', () => {
    assert.ok(
      Math.abs(resolveOrbRotation(0.3, 0.5, false, 1) - 0.45) < Number.EPSILON
    );
  });
});
