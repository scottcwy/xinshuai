import { apiPost } from '@/lib/api-client';

type AdminImageUploadResponse = {
  asset: {
    publicUrl: string | null;
  };
};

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
  if (!result.asset.publicUrl) {
    throw new Error('图片上传成功但未返回公开地址');
  }
  return result.asset.publicUrl;
}

export const uploadAdminImage = (file: File) =>
  uploadImage(file, '/api/admin/media-assets/');

export const uploadUserImage = (file: File) =>
  uploadImage(file, '/api/me/images');
