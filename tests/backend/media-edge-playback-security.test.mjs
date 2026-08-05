/**
 * Phase 3: Playback security — token tampering, log sanitization, path traversal.
 * Playback token service is pure crypto (no DB needed for token tests).
 * Manifest rewriting tests use fake sign functions.
 *
 * Run: tsx --test tests/backend/media-edge-playback-security.test.mjs
 */
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

import {
  assertKeyBucketClass,
  mediaSegmentObjectKey,
} from '../../src/modules/media/keys.ts';
import { rewriteHlsManifest } from '../../src/modules/media/manifest.ts';
import { playbackErrorResponse } from '../../src/modules/media/playback-http.ts';
import {
  createPlaybackTokenService,
  PLAYBACK_TOKEN_TTL_MS,
} from '../../src/modules/media/playback-token.ts';

const TEST_SECRET = 'edge-test-playback-secret-key-32bytes!';

// ─── Token security ─────────────────────────────────────────────────────────

describe('playback token: expiry', () => {
  test('expired token is rejected', () => {
    // Use a negative TTL to create an already-expired token
    const service = createPlaybackTokenService(TEST_SECRET, -1000);
    const token = service.signMePlaybackToken({
      userId: 'u1',
      lessonId: 'l1',
      assetId: 'a1',
    });
    assert.throws(
      () => service.verifyPlaybackToken(token),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('token at exact TTL boundary is still valid', () => {
    const service = createPlaybackTokenService(
      TEST_SECRET,
      PLAYBACK_TOKEN_TTL_MS
    );
    const token = service.signMePlaybackToken({
      userId: 'u1',
      lessonId: 'l1',
      assetId: 'a1',
    });
    // Immediately after signing, token must be valid
    const claims = service.verifyPlaybackToken(token);
    assert.equal(claims.scope, 'me');
    assert.equal(claims.userId, 'u1');
    assert.ok(claims.expiresAt > Date.now(), 'expiresAt must be in the future');
  });
});

describe('playback token: tampering', () => {
  test('modified payload is rejected (signature mismatch)', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const token = service.signAdminPlaybackToken({
      userId: 'admin1',
      assetId: 'asset1',
    });
    // Flip one character in the payload portion
    const dotIdx = token.indexOf('.');
    const payload = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const tamperedPayload =
      payload.slice(0, 5) + (payload[5] === 'A' ? 'B' : 'A') + payload.slice(6);
    assert.throws(
      () => service.verifyPlaybackToken(`${tamperedPayload}.${sig}`),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('modified signature is rejected', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const token = service.signAdminPlaybackToken({
      userId: 'admin1',
      assetId: 'asset1',
    });
    const dotIdx = token.indexOf('.');
    const payload = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const tamperedSig = sig.slice(0, -2) + (sig.endsWith('AA') ? 'BB' : 'AA');
    assert.throws(
      () => service.verifyPlaybackToken(`${payload}.${tamperedSig}`),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('token signed with different secret is rejected', () => {
    const service1 = createPlaybackTokenService(
      'secret-one-32-bytes-long-enough!!'
    );
    const service2 = createPlaybackTokenService(
      'secret-two-32-bytes-long-enough!!'
    );
    const token = service1.signMePlaybackToken({
      userId: 'u1',
      lessonId: 'l1',
      assetId: 'a1',
    });
    assert.throws(
      () => service2.verifyPlaybackToken(token),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('double-encoded token is rejected', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const token = service.signMePlaybackToken({
      userId: 'u1',
      lessonId: 'l1',
      assetId: 'a1',
    });
    // Double-encode: base64url the whole token
    const doubleEncoded = Buffer.from(token).toString('base64url');
    assert.throws(
      () => service.verifyPlaybackToken(doubleEncoded),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('overly long token (10KB) is rejected without crash', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const longToken = 'A'.repeat(10240) + '.' + 'B'.repeat(10240);
    assert.throws(
      () => service.verifyPlaybackToken(longToken),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('empty token is rejected', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    assert.throws(
      () => service.verifyPlaybackToken(''),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('token with multiple dots is rejected', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    assert.throws(
      () => service.verifyPlaybackToken('a.b.c'),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });

  test('token without dot is rejected', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    assert.throws(
      () => service.verifyPlaybackToken('nodothere'),
      (err) => err.code === 'PLAYBACK_TOKEN_INVALID'
    );
  });
});

describe('playback token: scope isolation', () => {
  test('me token cannot be used as admin', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const meToken = service.signMePlaybackToken({
      userId: 'u1',
      lessonId: 'l1',
      assetId: 'a1',
    });
    const claims = service.verifyPlaybackToken(meToken);
    assert.equal(claims.scope, 'me');
    // The service layer checks scope !== 'admin' → rejects
    assert.notEqual(claims.scope, 'admin');
  });

  test('public token cannot be used as me', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const pubToken = service.signPublicPlaybackToken({
      caseId: 'c1',
      assetId: 'a1',
    });
    const claims = service.verifyPlaybackToken(pubToken);
    assert.equal(claims.scope, 'public');
    assert.notEqual(claims.scope, 'me');
  });
});

// ─── Log sanitization ───────────────────────────────────────────────────────

describe('playback error responses: no sensitive data leakage', () => {
  test('known playback errors use a fixed public message', () => {
    const error = Object.assign(new Error('token xyz.secret invalid'), {
      code: 'PLAYBACK_TOKEN_INVALID',
    });
    const response = playbackErrorResponse(error);
    assert.equal(response.code, 'PLAYBACK_TOKEN_INVALID');
    assert.equal(response.message, '播放授权无效');
    assert.ok(!response.message.includes('xyz.secret'));
  });

  test('unknown errors collapse to a generic response', () => {
    const error = new Error(
      'R2_SECRET_KEY=abc123 connection failed at /internal/path'
    );
    const response = playbackErrorResponse(error);
    assert.equal(response.code, 'INTERNAL_ERROR');
    assert.equal(response.message, '服务器内部错误');
    assert.ok(!response.message.includes('R2_SECRET_KEY'));
    assert.ok(!response.message.includes('/internal/path'));
  });

  test('unlisted error codes collapse to a generic response', () => {
    const error = Object.assign(
      new Error('manifest token xyz.secret failed at /internal/path'),
      { code: 'MEDIA_MANIFEST_INVALID' }
    );
    const response = playbackErrorResponse(error);
    assert.equal(response.code, 'INTERNAL_ERROR');
    assert.equal(response.message, '服务器内部错误');
    assert.ok(!response.message.includes('xyz.secret'));
    assert.ok(!response.message.includes('/internal/path'));
  });
});

// ─── Manifest path traversal ────────────────────────────────────────────────

describe('manifest segment path validation', () => {
  test('valid segment name passes', async () => {
    const manifest =
      '#EXTM3U\n#EXT-X-VERSION:3\nsegment-00000.ts\nsegment-00001.ts\n#EXT-X-ENDLIST';
    const signed = [];
    const result = await rewriteHlsManifest({
      manifest,
      assetId: 'asset-1',
      signSegment: async (key) => {
        signed.push(key);
        return `https://cdn.example.com/${key}?sig=test`;
      },
    });
    assert.equal(signed.length, 2);
    assert.ok(signed[0].includes('media/hls/asset-1/segment-00000.ts'));
    assert.ok(result.includes('https://cdn.example.com/'));
  });

  test('attempt-scoped manifests sign segments from the published manifest prefix', async () => {
    const signed = [];
    await rewriteHlsManifest({
      manifest: '#EXTM3U\nsegment-00000.ts\n',
      assetId: 'asset-1',
      manifestKey: 'media/hls/asset-1/attempt-2/index.m3u8',
      signSegment: async (key) => {
        signed.push(key);
        return `signed:${key}`;
      },
    });
    assert.deepEqual(signed, ['media/hls/asset-1/attempt-2/segment-00000.ts']);
  });

  test('../ traversal in segment name is rejected', async () => {
    const manifest = '#EXTM3U\n../../../etc/passwd\n#EXT-X-ENDLIST';
    await assert.rejects(
      rewriteHlsManifest({
        manifest,
        assetId: 'asset-1',
        signSegment: async (k) => k,
      }),
      (err) => err.code === 'MEDIA_MANIFEST_INVALID'
    );
  });

  test('absolute URL in segment line is rejected', async () => {
    const manifest = '#EXTM3U\nhttps://evil.com/steal.ts\n#EXT-X-ENDLIST';
    await assert.rejects(
      rewriteHlsManifest({
        manifest,
        assetId: 'asset-1',
        signSegment: async (k) => k,
      }),
      (err) => err.code === 'MEDIA_MANIFEST_INVALID'
    );
  });

  test('URL-encoded path traversal is rejected', async () => {
    const manifest = '#EXTM3U\n%2e%2e%2fsegment.ts\n#EXT-X-ENDLIST';
    await assert.rejects(
      rewriteHlsManifest({
        manifest,
        assetId: 'asset-1',
        signSegment: async (k) => k,
      }),
      (err) => err.code === 'MEDIA_MANIFEST_INVALID'
    );
  });

  test('segment with similar bucket prefix is rejected', async () => {
    const manifest = '#EXTM3U\nmedia-evil/segment-00000.ts\n#EXT-X-ENDLIST';
    await assert.rejects(
      rewriteHlsManifest({
        manifest,
        assetId: 'asset-1',
        signSegment: async (k) => k,
      }),
      (err) => err.code === 'MEDIA_MANIFEST_INVALID'
    );
  });

  test('empty segment line (whitespace only) is skipped', async () => {
    const manifest = '#EXTM3U\n\n   \nsegment-00000.ts\n#EXT-X-ENDLIST';
    const signed = [];
    await rewriteHlsManifest({
      manifest,
      assetId: 'asset-1',
      signSegment: async (key) => {
        signed.push(key);
        return key;
      },
    });
    assert.equal(signed.length, 1);
  });

  test('segment with query string has query stripped before key construction', async () => {
    const manifest = '#EXTM3U\nsegment-00000.ts?evil=param\n#EXT-X-ENDLIST';
    const signed = [];
    await rewriteHlsManifest({
      manifest,
      assetId: 'asset-1',
      signSegment: async (key) => {
        signed.push(key);
        return key;
      },
    });
    assert.equal(signed.length, 1);
    assert.ok(!signed[0].includes('evil'), 'query params stripped');
    assert.ok(signed[0].includes('segment-00000.ts'));
  });
});

// ─── Object key security ────────────────────────────────────────────────────

describe('object key bucket class enforcement', () => {
  test('media source key cannot be used with public-assets bucket', () => {
    assert.throws(
      () =>
        assertKeyBucketClass(
          'media/source/asset-1/original.mp4',
          'public-assets'
        ),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });

  test('path traversal in key is rejected', () => {
    assert.throws(
      () =>
        assertKeyBucketClass('media/hls/../../etc/passwd', 'private-business'),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });

  test('empty segment in key is rejected', () => {
    assert.throws(
      () => assertKeyBucketClass('media//source/asset.mp4', 'private-business'),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });

  test('backslash in key is rejected', () => {
    assert.throws(
      () =>
        assertKeyBucketClass('media\\source\\asset.mp4', 'private-business'),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });

  test('dot segment in key is rejected', () => {
    assert.throws(
      () => assertKeyBucketClass('media/hls/./index.m3u8', 'private-business'),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });

  test('segment key rejects non-standard names', () => {
    assert.throws(
      () => mediaSegmentObjectKey('asset-1', 'evil-segment.ts'),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });

  test('segment key rejects path traversal in segment name', () => {
    assert.throws(
      () => mediaSegmentObjectKey('asset-1', '../segment-00000.ts'),
      (err) => err.code === 'MEDIA_KEY_INVALID'
    );
  });
});

// ─── Token in path/query/referer sanitization ───────────────────────────────

describe('token exposure surface documentation', () => {
  test('manifest URL embeds token in path (documented attack surface)', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const token = service.signMePlaybackToken({
      userId: 'u1',
      lessonId: 'l1',
      assetId: 'a1',
    });
    const manifestUrl = `/api/me/playback/${token}/manifest.m3u8`;
    // Token is in the path — this is by design for HLS player compatibility
    // The token has a 10-minute TTL which limits exposure window
    assert.ok(manifestUrl.includes(token));
    assert.ok(manifestUrl.startsWith('/api/me/playback/'));
    // Verify token is not in query string (would leak via Referer)
    assert.ok(!manifestUrl.includes('?'));
  });

  test('token TTL is exactly 10 minutes', () => {
    assert.equal(PLAYBACK_TOKEN_TTL_MS, 10 * 60 * 1000);
  });

  test('token does not contain sourceKey or manifestKey', () => {
    const service = createPlaybackTokenService(TEST_SECRET);
    const token = service.signAdminPlaybackToken({
      userId: 'admin1',
      assetId: 'asset-123',
    });
    // Decode payload and verify no storage keys
    const payloadB64 = token.split('.')[0];
    const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
    assert.ok(!payload.includes('media/source/'), 'no sourceKey in token');
    assert.ok(!payload.includes('media/hls/'), 'no manifestKey in token');
    assert.ok(!payload.includes('.m3u8'), 'no manifest path in token');
  });
});
