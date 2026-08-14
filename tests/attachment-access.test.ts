import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient } from '@tanstack/react-query';

import {
  isAttachmentAccessExpired,
  readAttachmentFromBatchCache,
} from '@/components/media/attachment-access';

function item(id: string, expiresAt: string) {
  return {
    id,
    kind: 'video' as const,
    mimeType: 'video/mp4',
    inlineUrl: `https://r2.example/${id}?inline`,
    downloadUrl: `https://r2.example/${id}?download`,
    expiresAt,
  };
}

const NOW = Date.parse('2026-08-14T12:00:00.000Z');

test('isAttachmentAccessExpired：未来未过期、安全余量内过期、过去过期、无效值视为过期', () => {
  assert.equal(
    isAttachmentAccessExpired('2026-08-14T12:09:00.000Z', NOW),
    false
  );
  // 12:01 距 12:00 仅 60s，落在安全余量边界（expires - 60s <= now）→ 过期。
  assert.equal(
    isAttachmentAccessExpired('2026-08-14T12:01:00.000Z', NOW),
    true
  );
  assert.equal(
    isAttachmentAccessExpired('2026-08-14T11:58:00.000Z', NOW),
    true
  );
  assert.equal(
    isAttachmentAccessExpired('2026-08-14T11:00:00.000Z', NOW),
    true
  );
  assert.equal(isAttachmentAccessExpired('not-a-date', NOW), true);
});

test('readAttachmentFromBatchCache：批量命中直接返回；过期项视为 miss；未命中返回 null', () => {
  const client = new QueryClient();
  const key = ['assignment-media-access', 'assignment-1'];
  const fresh = new Date(Date.now() + 5 * 60_000).toISOString();
  const expired = new Date(Date.now() - 60_000).toISOString();

  client.setQueryData(key, {
    media: [item('media-1', fresh)],
    attachments: [item('attach-1', fresh), item('attach-expired', expired)],
  });

  assert.equal(
    readAttachmentFromBatchCache(client, 'assignment-1', 'attach-1')?.id,
    'attach-1'
  );
  assert.equal(
    readAttachmentFromBatchCache(client, 'assignment-1', 'attach-expired'),
    null
  );
  assert.equal(
    readAttachmentFromBatchCache(client, 'assignment-1', 'missing'),
    null
  );
});

test('readAttachmentFromBatchCache：兼容批量响应为裸数组的形态', () => {
  const client = new QueryClient();
  const fresh = new Date(Date.now() + 5 * 60_000).toISOString();
  client.setQueryData(
    ['assignment-media-access', 'assignment-2'],
    [item('a', fresh)]
  );
  assert.equal(
    readAttachmentFromBatchCache(client, 'assignment-2', 'a')?.id,
    'a'
  );
});
