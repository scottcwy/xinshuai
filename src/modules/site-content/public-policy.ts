import { publicImageMap } from '@/modules/public-content/media';

type PublicSiteImage = { id: string; url: string };

type JsonObject = Record<string, unknown>;

const isImageAssetKey = (key: string) =>
  key === 'imageAssetId' || key.endsWith('ImageAssetId');

function clone(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

function collectImageIds(value: unknown, target: string[]) {
  if (Array.isArray(value)) {
    for (const item of value) collectImageIds(item, target);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (isImageAssetKey(key) && typeof child === 'string') {
      target.push(child);
    }
    collectImageIds(child, target);
  }
}

function projectImages(
  value: unknown,
  images: Map<string, PublicSiteImage>
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => projectImages(item, images));
  }
  if (!value || typeof value !== 'object') return value;

  const result: JsonObject = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'logo' + 'ImageAssetId') {
      const logoImage =
        typeof child === 'string' ? images.get(child) || null : null;
      result.logoImage = logoImage;
      continue;
    }
    if (isImageAssetKey(key)) {
      const outputKey = key.replace(/AssetId$/, '');
      result[outputKey] =
        typeof child === 'string' ? images.get(child) || null : null;
      continue;
    }
    result[key] = projectImages(child, images);
  }
  return result;
}

export async function toPublicSiteContent(tx: any, content: unknown) {
  const input = clone(content);
  const assetIds: string[] = [];
  collectImageIds(input, assetIds);
  const images = await publicImageMap(tx, assetIds);
  return projectImages(input, images);
}
