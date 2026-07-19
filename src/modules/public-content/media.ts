import { and, eq, inArray, isNull } from 'drizzle-orm';

import { mediaAsset } from '@/config/db/schema';
import { getStorage } from '@/modules/storage/service';

export type PublicImage = { id: string; url: string };

type PublicAssetError = Error & { code: string };

function publicAssetError(message = '公开图片资产无效'): PublicAssetError {
  const error = new Error(message) as PublicAssetError;
  error.code = 'PUBLIC_ASSET_INVALID';
  return error;
}

export async function assertPublicImageAsset(tx: any, assetId: string | null) {
  if (!assetId) return;
  const [asset] = await tx
    .select({ id: mediaAsset.id })
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.id, assetId),
        eq(mediaAsset.kind, 'image'),
        eq(mediaAsset.bucketClass, 'public-assets'),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (!asset) throw publicAssetError();
}

export async function assertPrivateVideoAsset(tx: any, assetId: string | null) {
  if (!assetId) return;
  const [asset] = await tx
    .select({ id: mediaAsset.id })
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.id, assetId),
        eq(mediaAsset.kind, 'video'),
        eq(mediaAsset.bucketClass, 'private-business'),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (!asset) throw publicAssetError('公开视频资产无效');
}

export async function listReadyPrivateVideoIds(tx: any, assetIds: string[]) {
  if (assetIds.length === 0) return new Set<string>();
  const rows = await tx
    .select({ id: mediaAsset.id })
    .from(mediaAsset)
    .where(
      and(
        inArray(mediaAsset.id, assetIds),
        eq(mediaAsset.kind, 'video'),
        eq(mediaAsset.bucketClass, 'private-business'),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt)
      )
    );
  return new Set(rows.map((row: { id: string }) => row.id));
}

export async function publicImageMap(tx: any, assetIds: string[]) {
  const result = new Map<string, PublicImage>();
  const ids = [...new Set(assetIds.filter(Boolean))];
  if (ids.length === 0) return result;

  const rows = await tx
    .select({
      id: mediaAsset.id,
      sourceKey: mediaAsset.sourceKey,
    })
    .from(mediaAsset)
    .where(
      and(
        inArray(mediaAsset.id, ids),
        eq(mediaAsset.kind, 'image'),
        eq(mediaAsset.bucketClass, 'public-assets'),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt)
      )
    );
  const storage = await getStorage();
  if (!storage) return result;
  for (const row of rows) {
    const url = storage.getPublicUrl({ key: row.sourceKey });
    if (url) result.set(row.id, { id: row.id, url });
  }
  return result;
}

export function requirePublicImage(
  map: Map<string, PublicImage>,
  assetId: string | null
) {
  if (!assetId) return null;
  return map.get(assetId) || null;
}
