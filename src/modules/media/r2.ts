import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { buildS3ObjectUrl } from '@/core/storage/object-url';
import { envConfigs } from '@/config';

import { paginateAllKeys } from './r2-list';

type R2Error = Error & { code: string };

function r2Error(
  message: string,
  code: R2Error['code'] = 'MEDIA_STORAGE_UNAVAILABLE'
): R2Error {
  const error = new Error(message) as R2Error;
  error.code = code;
  return error;
}

export type R2BucketClass = 'public-assets' | 'private-business' | 'backup';

export type R2ObjectInput = {
  bucketClass: R2BucketClass;
  key: string;
  filePath: string;
  contentType: string;
  disposition?: 'inline' | 'attachment';
  signal?: AbortSignal;
};

export type R2ObjectDownloadInput = {
  bucketClass: R2BucketClass;
  key: string;
  filePath: string;
  expectedSizeBytes?: number | null;
  signal?: AbortSignal;
};

export type R2ObjectHeadInput = Pick<R2ObjectInput, 'bucketClass' | 'key'> & {
  signal?: AbortSignal;
};

export type R2ObjectHeadResult = {
  exists: boolean;
  sizeBytes: number | null;
  contentType: string | null;
};

export type R2ObjectHead = R2ObjectHeadResult;

export type R2SignedGetInput = {
  bucketClass: R2BucketClass;
  key: string;
  expiresInSeconds?: number;
  responseContentDisposition?: string;
};

export type R2ListClient = {
  endpoint: string;
  bucket: string;
  fetch(request: Request): Promise<Response>;
};

export type R2ObjectStore = {
  putObject(input: R2ObjectInput): Promise<void>;
  deleteObject(
    input: Pick<R2ObjectInput, 'bucketClass' | 'key'> & {
      signal?: AbortSignal;
    }
  ): Promise<void>;
  headObject(input: R2ObjectHeadInput): Promise<boolean>;
  headObjectMetadata?(input: R2ObjectHeadInput): Promise<R2ObjectHead>;
  /** Optional metadata form; legacy adapters may provide only headObject. */
  headObjectInfo?: (input: R2ObjectHeadInput) => Promise<R2ObjectHeadResult>;
  readObjectText(
    input: Pick<R2ObjectInput, 'bucketClass' | 'key'> & {
      signal?: AbortSignal;
    }
  ): Promise<string>;
};

function bucketConfig(bucketClass: R2BucketClass) {
  if (bucketClass === 'public-assets') {
    return {
      bucket: envConfigs.r2_public_bucket,
      endpoint: envConfigs.r2_public_endpoint,
      accessKey: envConfigs.r2_public_access_key,
      secretKey: envConfigs.r2_public_secret_key,
      region: envConfigs.r2_public_region,
    };
  }
  if (bucketClass === 'private-business') {
    return {
      bucket: envConfigs.r2_private_bucket,
      endpoint: envConfigs.r2_private_endpoint,
      accessKey: envConfigs.r2_private_access_key,
      secretKey: envConfigs.r2_private_secret_key,
      region: envConfigs.r2_private_region,
    };
  }
  return {
    bucket: envConfigs.r2_backup_bucket,
    endpoint: envConfigs.r2_backup_endpoint,
    accessKey: envConfigs.r2_backup_access_key,
    secretKey: envConfigs.r2_backup_secret_key,
    region: envConfigs.r2_backup_region,
  };
}

function objectUrl(bucketClass: R2BucketClass, key: string) {
  const config = bucketConfig(bucketClass);
  if (!config.bucket || !config.endpoint) {
    throw r2Error('R2 Bucket 配置不完整');
  }
  const url = new URL(
    buildS3ObjectUrl({
      endpoint: config.endpoint,
      bucket: config.bucket,
      key,
    })
  );
  return { config, url };
}

async function clientFor(bucketClass: R2BucketClass) {
  const config = bucketConfig(bucketClass);
  if (!config.accessKey || !config.secretKey) {
    throw r2Error('R2 凭证配置不完整');
  }
  const { AwsClient } = await import('aws4fetch');
  return new AwsClient({
    accessKeyId: config.accessKey,
    secretAccessKey: config.secretKey,
    region: config.region || 'auto',
    service: 's3',
    retries: 2,
  });
}

export async function createR2ListClient(
  bucketClass: R2BucketClass
): Promise<R2ListClient> {
  const config = bucketConfig(bucketClass);
  if (!config.bucket || !config.endpoint) {
    throw r2Error('R2 Bucket 配置不完整');
  }
  const client = await clientFor(bucketClass);
  return {
    endpoint: config.endpoint,
    bucket: config.bucket,
    fetch: (request) => client.fetch(request),
  };
}

export async function listR2ObjectKeys(
  bucketClass: R2BucketClass,
  prefix: string
) {
  if (!prefix.trim()) throw r2Error('R2 对象前缀无效');
  const client = await createR2ListClient(bucketClass);
  const result = await paginateAllKeys({
    fetch: client.fetch,
    endpoint: client.endpoint,
    bucket: client.bucket,
    prefix,
  });
  return result.objects.map((object) => object.key);
}

export async function headR2Object(
  input: R2ObjectHeadInput
): Promise<R2ObjectHeadResult> {
  const { url } = objectUrl(input.bucketClass, input.key);
  const client = await clientFor(input.bucketClass);
  let response: Response;
  try {
    response = await client.fetch(
      new Request(url, { method: 'HEAD', signal: input.signal })
    );
  } catch (error) {
    if (
      input.signal?.aborted ||
      (error as { name?: string })?.name === 'AbortError'
    ) {
      throw error;
    }
    throw r2Error('R2 对象确认服务暂不可用');
  }
  if (response.status === 404) {
    return { exists: false, sizeBytes: null, contentType: null };
  }
  if (response.status === 403) {
    throw r2Error('COS 对象访问被拒绝', 'COS_UPLOAD_FORBIDDEN');
  }
  if (!response.ok) {
    throw r2Error(`R2 对象确认失败（${response.status}）`);
  }
  const sizeRaw = response.headers.get('content-length');
  const sizeBytes = sizeRaw === null ? null : Number(sizeRaw);
  return {
    exists: true,
    sizeBytes:
      sizeBytes !== null && Number.isSafeInteger(sizeBytes) && sizeBytes >= 0
        ? sizeBytes
        : null,
    contentType: response.headers.get('content-type'),
  };
}

export const r2ObjectStore: R2ObjectStore = {
  async putObject(input) {
    const { url } = objectUrl(input.bucketClass, input.key);
    const client = await clientFor(input.bucketClass);
    const fileStat = await stat(input.filePath);
    const headers = new Headers({
      'Content-Type': input.contentType,
      'Content-Disposition': input.disposition || 'inline',
      'Content-Length': String(fileStat.size),
      // Supplying this header lets aws4fetch sign without cloning the stream.
      'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD',
    });
    let response: Response;
    try {
      response = await client.fetch(
        new Request(url, {
          method: 'PUT',
          headers,
          body: createReadStream(input.filePath) as unknown as BodyInit,
          signal: input.signal,
          duplex: 'half',
        } as RequestInit & { duplex: 'half' })
      );
    } catch (error) {
      if (
        input.signal?.aborted ||
        (error as { name?: string })?.name === 'AbortError'
      ) {
        throw error;
      }
      throw r2Error('R2 上传服务暂不可用');
    }
    if (response.status === 403) {
      throw r2Error('COS 对象访问被拒绝', 'COS_UPLOAD_FORBIDDEN');
    }
    if (!response.ok) {
      throw r2Error(`R2 上传失败（${response.status}）`);
    }
  },

  async deleteObject(input) {
    const { url } = objectUrl(input.bucketClass, input.key);
    const client = await clientFor(input.bucketClass);
    let response: Response;
    try {
      response = await client.fetch(
        new Request(url, { method: 'DELETE', signal: input.signal })
      );
    } catch (error) {
      if (
        input.signal?.aborted ||
        (error as { name?: string })?.name === 'AbortError'
      ) {
        throw error;
      }
      throw r2Error('R2 删除服务暂不可用');
    }
    if (response.status === 403) {
      throw r2Error('COS 对象访问被拒绝', 'COS_UPLOAD_FORBIDDEN');
    }
    if (!response.ok && response.status !== 404) {
      throw r2Error(`R2 删除失败（${response.status}）`);
    }
  },

  async headObject(input) {
    return (await headR2Object(input)).exists;
  },

  async headObjectMetadata(input) {
    return headR2Object(input);
  },

  async headObjectInfo(input) {
    return headR2Object(input);
  },

  readObjectText(input) {
    return readR2ObjectText(input);
  },
};

export async function downloadR2Object(input: R2ObjectDownloadInput) {
  const expectedSizeBytes = input.expectedSizeBytes;
  if (
    expectedSizeBytes !== undefined &&
    expectedSizeBytes !== null &&
    (!Number.isSafeInteger(expectedSizeBytes) || expectedSizeBytes < 0)
  ) {
    throw r2Error('媒体源对象大小无效', 'MEDIA_SOURCE_METADATA_INVALID');
  }
  const { url } = objectUrl(input.bucketClass, input.key);
  const client = await clientFor(input.bucketClass);
  const response = await client.fetch(
    new Request(url, { method: 'GET', signal: input.signal })
  );
  if (!response.ok || !response.body) {
    throw r2Error(
      `R2 下载失败（${response.status}）`,
      response.status === 404 ? 'MEDIA_OBJECT_NOT_FOUND' : undefined
    );
  }

  if (expectedSizeBytes !== undefined && expectedSizeBytes !== null) {
    const rawContentLength = response.headers.get('content-length');
    const contentLength =
      rawContentLength === null ? null : Number(rawContentLength);
    if (
      contentLength !== null &&
      Number.isSafeInteger(contentLength) &&
      contentLength !== expectedSizeBytes
    ) {
      await response.body?.cancel().catch(() => undefined);
      throw r2Error('R2 下载大小与 HEAD 不一致', 'MEDIA_SOURCE_SIZE_MISMATCH');
    }
  }

  let downloadedBytes = 0;
  const sizeGuard =
    expectedSizeBytes === undefined || expectedSizeBytes === null
      ? null
      : new Transform({
          transform(chunk, _encoding, callback) {
            downloadedBytes += chunk.length;
            if (downloadedBytes > expectedSizeBytes) {
              callback(
                r2Error(
                  'R2 下载大小超过 HEAD 声明',
                  'MEDIA_SOURCE_SIZE_MISMATCH'
                )
              );
              return;
            }
            callback(null, chunk);
          },
        });

  const streams = [
    Readable.fromWeb(response.body as any),
    ...(sizeGuard ? [sizeGuard] : []),
    createWriteStream(input.filePath),
  ];
  await pipeline(streams as any, { signal: input.signal });
  if (
    expectedSizeBytes !== undefined &&
    expectedSizeBytes !== null &&
    downloadedBytes !== expectedSizeBytes
  ) {
    throw r2Error('R2 下载大小与 HEAD 不一致', 'MEDIA_SOURCE_SIZE_MISMATCH');
  }
}

export async function readR2ObjectText(input: {
  bucketClass: R2BucketClass;
  key: string;
  signal?: AbortSignal;
}) {
  const { url } = objectUrl(input.bucketClass, input.key);
  const client = await clientFor(input.bucketClass);
  const response = await client.fetch(
    new Request(url, { method: 'GET', signal: input.signal })
  );
  if (!response.ok) {
    throw r2Error(
      `R2 读取失败（${response.status}）`,
      response.status === 404 ? 'MEDIA_OBJECT_NOT_FOUND' : undefined
    );
  }
  return response.text();
}

export async function createR2SignedGetUrl(input: R2SignedGetInput) {
  const expiresInSeconds = input.expiresInSeconds ?? 900;
  if (
    !Number.isInteger(expiresInSeconds) ||
    expiresInSeconds < 1 ||
    expiresInSeconds > 604800
  ) {
    throw r2Error('R2 签名 URL 有效期无效');
  }
  const { url } = objectUrl(input.bucketClass, input.key);
  url.searchParams.set('X-Amz-Expires', String(expiresInSeconds));
  if (input.responseContentDisposition) {
    url.searchParams.set(
      'response-content-disposition',
      input.responseContentDisposition
    );
  }
  const client = await clientFor(input.bucketClass);
  const signed = await client.sign(url, {
    method: 'GET',
    aws: { signQuery: true },
  });
  return signed.url.toString();
}

export function getPublicAssetUrl(key: string) {
  const domain = envConfigs.r2_public_domain.trim().replace(/\/$/, '');
  return domain
    ? `${domain}/${key.split('/').map(encodeURIComponent).join('/')}`
    : null;
}

export async function createPublicR2Upload(
  filePath: string,
  key: string,
  contentType: string
) {
  return r2ObjectStore.putObject({
    bucketClass: 'public-assets',
    key,
    filePath,
    contentType,
  });
}

export async function createPrivateR2Upload(
  filePath: string,
  key: string,
  contentType: string
) {
  return r2ObjectStore.putObject({
    bucketClass: 'private-business',
    key,
    filePath,
    contentType,
  });
}

export async function deleteR2Object(bucketClass: R2BucketClass, key: string) {
  return r2ObjectStore.deleteObject({ bucketClass, key });
}
