import { buildS3ObjectUrl } from '@/core/storage/object-url';

export type MinioUploadConfig = {
  bucket: string;
  endpoint: string;
  accessKey: string;
  secretKey: string;
  region: string;
};

export type MinioUploadAuthorization = {
  provider: 'minio';
  uploadUrl: string;
  contentType: string;
  expiresAt: Date;
};

type MinioUploadError = Error & { code: string };

function minioUploadError(code: string, message: string): MinioUploadError {
  const error = new Error(message) as MinioUploadError;
  error.code = code;
  return error;
}

function assertConfig(config: MinioUploadConfig) {
  if (
    !config.bucket.trim() ||
    !config.endpoint.trim() ||
    !config.accessKey.trim() ||
    !config.secretKey.trim() ||
    !config.region.trim()
  ) {
    throw minioUploadError(
      'MINIO_UPLOAD_UNAVAILABLE',
      'MinIO 视频直传未配置完整'
    );
  }
  const endpoint = new URL(config.endpoint);
  if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') {
    throw minioUploadError(
      'MINIO_UPLOAD_UNAVAILABLE',
      'MinIO 视频直传地址无效'
    );
  }
}

export async function createMinioUploadAuthorization(input: {
  config: MinioUploadConfig;
  key: string;
  contentType: string;
  expiresInSeconds?: number;
  now?: Date;
}): Promise<MinioUploadAuthorization> {
  assertConfig(input.config);
  if (!input.key.trim() || !input.contentType.trim()) {
    throw minioUploadError(
      'MINIO_UPLOAD_UNAVAILABLE',
      'MinIO 视频直传参数无效'
    );
  }
  const expiresInSeconds = input.expiresInSeconds ?? 600;
  if (
    !Number.isSafeInteger(expiresInSeconds) ||
    expiresInSeconds < 60 ||
    expiresInSeconds > 900
  ) {
    throw minioUploadError(
      'MINIO_UPLOAD_UNAVAILABLE',
      'MinIO 视频直传有效期无效'
    );
  }

  const now = input.now || new Date();
  const uploadUrl = new URL(
    buildS3ObjectUrl({
      endpoint: input.config.endpoint,
      bucket: input.config.bucket,
      key: input.key,
    })
  );
  uploadUrl.searchParams.set('X-Amz-Expires', String(expiresInSeconds));

  const { AwsV4Signer } = await import('aws4fetch');
  let signed: { url: URL };
  try {
    signed = await new AwsV4Signer({
      method: 'PUT',
      url: uploadUrl.toString(),
      accessKeyId: input.config.accessKey,
      secretAccessKey: input.config.secretKey,
      service: 's3',
      region: input.config.region,
      signQuery: true,
    }).sign();
  } catch {
    throw minioUploadError(
      'MINIO_UPLOAD_UNAVAILABLE',
      'MinIO 视频直传授权失败，请检查本地对象存储配置'
    );
  }

  return {
    provider: 'minio',
    uploadUrl: signed.url.toString(),
    contentType: input.contentType,
    expiresAt: new Date(now.getTime() + expiresInSeconds * 1000),
  };
}
