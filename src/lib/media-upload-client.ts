import { apiPost } from '@/lib/api-client';

type AdminImageUploadResponse = {
  asset?: {
    id?: string;
    kind?: string;
    status?: string;
    mimeType?: string;
    publicUrl?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
  };
};

function normalizeMimeType(value: unknown) {
  return typeof value === 'string'
    ? value.split(';', 1)[0].trim().toLowerCase()
    : '';
}

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `image-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function uploadImage(file: File, endpoint: string) {
  const formData = new FormData();
  formData.append('kind', 'image');
  formData.append('title', file.name || '上传图片');
  formData.append('file', file);

  const result = await apiPost<AdminImageUploadResponse>(endpoint, formData, {
    headers: { 'Idempotency-Key': createIdempotencyKey() },
  });
  const asset = result.asset;
  const expectedMimeType = normalizeMimeType(file.type);
  const responseMimeType = normalizeMimeType(asset?.mimeType);
  if (
    typeof asset?.id !== 'string' ||
    !asset.id ||
    asset.kind !== 'image' ||
    asset.status !== 'ready' ||
    !expectedMimeType ||
    responseMimeType !== expectedMimeType ||
    !asset.publicUrl
  ) {
    throw new Error(
      asset?.errorMessage ||
        asset?.errorCode ||
        '图片上传未完成，请检查文件类型后重试'
    );
  }
  return asset.publicUrl;
}

export const uploadAdminImage = (file: File) =>
  uploadImage(file, '/api/admin/media-assets/');

export const uploadUserImage = (file: File) =>
  uploadImage(file, '/api/me/images');
