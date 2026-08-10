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

// Single-request budget for every COS/R2 operation. A fresh timeout is applied
// per attempt; the bounded retry loop may therefore run longer in total.
// Tests can shrink the budget through R2_REQUEST_TIMEOUT_MS.
function positiveMs(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const R2_REQUEST_TIMEOUT_MS = positiveMs(
  process.env.R2_REQUEST_TIMEOUT_MS,
  30_000
);
const R2_MAX_ATTEMPTS = 3;
const R2_BACKOFF_BASE_MS = 250;
const R2_BACKOFF_MAX_MS = 2_000;

// 大文件下载预算：整对象下载不再被固定 30s 掐断。按最坏 2MB/s 估算 + 余量；
// 未知大小时给宽松的固定预算。上限 60min 防失控（5GB ≈ 43.7min < 60min，
// 仅防 >6.91GB 失控对象；见 docs/specs/media-worker-size-budget-v1.md §3.2）。
export const R2_DOWNLOAD_RATE_BYTES_PER_SEC = 2 * 1024 * 1024;
export const R2_DOWNLOAD_BUDGET_MARGIN_MS = 60 * 1000;
export const R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS = 10 * 60 * 1000;
export const R2_DOWNLOAD_BUDGET_CAP_MS = 60 * 60 * 1000;

export function computeR2DownloadBudgetMs(
  expectedSizeBytes: number | null | undefined,
  baseMs = R2_REQUEST_TIMEOUT_MS
): number {
  const size =
    typeof expectedSizeBytes === 'number' &&
    Number.isFinite(expectedSizeBytes) &&
    expectedSizeBytes > 0
      ? expectedSizeBytes
      : 0;
  if (size <= 0) return R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS;
  const estimatedMs = Math.ceil((size / R2_DOWNLOAD_RATE_BYTES_PER_SEC) * 1000);
  // 小文件：估算耗时不超过基础预算时按未知大小给宽松固定预算。
  if (estimatedMs <= baseMs) {
    return Math.max(baseMs, R2_DOWNLOAD_UNKNOWN_SIZE_BUDGET_MS);
  }
  const budget = estimatedMs + R2_DOWNLOAD_BUDGET_MARGIN_MS;
  return Math.min(budget, R2_DOWNLOAD_BUDGET_CAP_MS);
}

// 大文件上传预算（putObject 大小感知）：按最坏 2MB/s 估算 + 60s 余量，
// 小文件（估算 ≤30s）取 30s 基础预算，安全上限 60min 与下载一致。
// 5GB → 2560s + 60s ≈ 43.7min < 60min；不套用下载的 unknown-size 10min 分支
// （见 docs/specs/media-worker-size-budget-v1.md §3.3）。
export const R2_UPLOAD_RATE_BYTES_PER_SEC = 2 * 1024 * 1024;
export const R2_UPLOAD_BUDGET_MARGIN_MS = 60 * 1000;
export const R2_UPLOAD_MIN_BUDGET_MS = 30 * 1000;
export const R2_UPLOAD_BUDGET_CAP_MS = 60 * 60 * 1000;

export function computeR2UploadBudgetMs(
  fileSizeBytes: number | null | undefined,
  baseMs = R2_UPLOAD_MIN_BUDGET_MS
): number {
  const size =
    typeof fileSizeBytes === 'number' &&
    Number.isFinite(fileSizeBytes) &&
    fileSizeBytes > 0
      ? fileSizeBytes
      : 0;
  if (size <= 0) return baseMs;
  const estimatedMs = Math.ceil((size / R2_UPLOAD_RATE_BYTES_PER_SEC) * 1000);
  // 小文件（估算 ≤ 基础预算）：取 30s 基础预算，不加余量。
  if (estimatedMs <= baseMs) return baseMs;
  const budget = estimatedMs + R2_UPLOAD_BUDGET_MARGIN_MS;
  return Math.min(budget, R2_UPLOAD_BUDGET_CAP_MS);
}

// Transient network/system failures worth one bounded retry. HTTP 5xx is
// handled separately on the response status.
const RETRYABLE_SYSTEM_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EPIPE',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'EPROTO',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_SOCKET_CLOSED',
  'ERR_STREAM_PREMATURE_CLOSE',
]);

function systemErrorCode(error: unknown): string {
  if (error instanceof Error) {
    const direct = (error as NodeJS.ErrnoException).code;
    if (direct) return direct;
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof Error) {
      const causeCode = (cause as NodeJS.ErrnoException).code;
      if (causeCode) return causeCode;
    }
    if (error.name) return error.name;
  }
  return 'UNKNOWN';
}

function isRetryableNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'TimeoutError') return true;
  if (RETRYABLE_SYSTEM_CODES.has(systemErrorCode(error))) return true;
  // undici wraps DNS/TLS/connect failures as TypeError: fetch failed.
  return error.name === 'TypeError' && /fetch failed/i.test(error.message);
}

function userAbortReason(
  signal: AbortSignal | undefined
): Error | DOMException | null {
  if (!signal?.aborted) return null;
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('The operation was aborted', 'AbortError');
}

function attemptSignal(
  signal: AbortSignal | undefined,
  timeoutMs = R2_REQUEST_TIMEOUT_MS
) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function sleepBackoff(attempt: number, signal?: AbortSignal) {
  const base = Math.min(R2_BACKOFF_BASE_MS * 2 ** attempt, R2_BACKOFF_MAX_MS);
  const delay = base + Math.floor(Math.random() * Math.max(1, base / 4));
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delay);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new DOMException('The operation was aborted', 'AbortError')
        );
      },
      { once: true }
    );
  });
}

type S3Attempt<T> =
  | { response: T }
  | { retryable: true; status?: number; error?: unknown };

async function withS3Retry<T>(input: {
  stage: string;
  signal?: AbortSignal;
  /** Per-attempt budget; defaults to the fixed small-operation timeout. */
  timeoutMs?: number;
  run: (signal: AbortSignal) => Promise<S3Attempt<T>>;
}): Promise<T> {
  let lastStatus: number | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < R2_MAX_ATTEMPTS; attempt += 1) {
    const aborted = userAbortReason(input.signal);
    if (aborted) throw aborted;
    const result = await input.run(
      attemptSignal(input.signal, input.timeoutMs ?? R2_REQUEST_TIMEOUT_MS)
    );
    if ('response' in result) return result.response;
    lastStatus = result.status;
    lastError = result.error;
    if (attempt < R2_MAX_ATTEMPTS - 1) {
      await sleepBackoff(attempt, input.signal);
    }
  }
  if (lastStatus !== undefined) {
    throw r2Error(`${input.stage}失败：HTTP ${lastStatus}`);
  }
  throw r2Error(`${input.stage}失败：系统错误 ${systemErrorCode(lastError)}`);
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

async function clientFor(bucketClass: R2BucketClass, retries = 2) {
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
    retries,
  });
}

async function fetchS3WithRetry(input: {
  bucketClass: R2BucketClass;
  stage: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  buildRequest: (signal: AbortSignal) => Request;
}): Promise<Response> {
  const client = await clientFor(input.bucketClass, 0);
  return withS3Retry<Response>({
    stage: input.stage,
    signal: input.signal,
    timeoutMs: input.timeoutMs,
    run: async (signal) => {
      let response: Response;
      try {
        // aws4fetch strips `signal` from the Request while signing, so the
        // per-attempt timeout must travel through the init argument.
        response = await client.fetch(input.buildRequest(signal), { signal });
      } catch (error) {
        const aborted = userAbortReason(input.signal);
        if (aborted) throw aborted;
        if (isRetryableNetworkError(error)) {
          return { retryable: true, error };
        }
        throw r2Error(`${input.stage}失败：系统错误 ${systemErrorCode(error)}`);
      }
      if (response.status >= 500) {
        await response.body?.cancel().catch(() => undefined);
        return { retryable: true, status: response.status };
      }
      return { response };
    },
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
  const response = await fetchS3WithRetry({
    bucketClass: input.bucketClass,
    stage: 'R2 对象确认',
    signal: input.signal,
    buildRequest: (signal) => new Request(url, { method: 'HEAD', signal }),
  });
  if (response.status === 404) {
    return { exists: false, sizeBytes: null, contentType: null };
  }
  if (response.status === 403) {
    throw r2Error('COS 对象访问被拒绝', 'COS_UPLOAD_FORBIDDEN');
  }
  if (!response.ok) {
    throw r2Error(`R2 对象确认失败：HTTP ${response.status}`);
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
    const fileStat = await stat(input.filePath);
    const uploadBudgetMs = computeR2UploadBudgetMs(fileStat.size);
    const headers = new Headers({
      'Content-Type': input.contentType,
      'Content-Disposition': input.disposition || 'inline',
      'Content-Length': String(fileStat.size),
      // Supplying this header lets aws4fetch sign without cloning the stream.
      'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD',
    });
    const response = await fetchS3WithRetry({
      bucketClass: input.bucketClass,
      stage: 'R2 上传',
      signal: input.signal,
      timeoutMs: uploadBudgetMs,
      buildRequest: (signal) =>
        new Request(url, {
          method: 'PUT',
          headers,
          body: createReadStream(input.filePath) as unknown as BodyInit,
          signal,
          duplex: 'half',
        } as RequestInit & { duplex: 'half' }),
    });
    if (response.status === 403) {
      throw r2Error('COS 对象访问被拒绝', 'COS_UPLOAD_FORBIDDEN');
    }
    if (!response.ok) {
      throw r2Error(`R2 上传失败：HTTP ${response.status}`);
    }
  },

  async deleteObject(input) {
    const { url } = objectUrl(input.bucketClass, input.key);
    const response = await fetchS3WithRetry({
      bucketClass: input.bucketClass,
      stage: 'R2 删除',
      signal: input.signal,
      buildRequest: (signal) => new Request(url, { method: 'DELETE', signal }),
    });
    if (response.status === 403) {
      throw r2Error('COS 对象访问被拒绝', 'COS_UPLOAD_FORBIDDEN');
    }
    if (!response.ok && response.status !== 404) {
      throw r2Error(`R2 删除失败：HTTP ${response.status}`);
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
  const client = await clientFor(input.bucketClass, 0);
  const downloadBudgetMs = computeR2DownloadBudgetMs(expectedSizeBytes);
  for (let attempt = 0; attempt < R2_MAX_ATTEMPTS; attempt += 1) {
    const aborted = userAbortReason(input.signal);
    if (aborted) throw aborted;
    // 连接/首字节保留基础 30s 语义；手动计时器在 fetch 返回后清除，
    // 不残留到主体下载阶段。
    const firstByteController = new AbortController();
    const firstByteTimer = setTimeout(
      () =>
        firstByteController.abort(
          new DOMException('The operation timed out.', 'TimeoutError')
        ),
      R2_REQUEST_TIMEOUT_MS
    );
    let response: Response;
    try {
      // aws4fetch strips `signal` from the Request while signing, so the
      // per-attempt timeout must travel through the init argument.
      response = await client.fetch(new Request(url, { method: 'GET' }), {
        signal: input.signal
          ? AbortSignal.any([input.signal, firstByteController.signal])
          : firstByteController.signal,
      });
    } catch (error) {
      const userAborted = userAbortReason(input.signal);
      if (userAborted) throw userAborted;
      if (attempt < R2_MAX_ATTEMPTS - 1 && isRetryableNetworkError(error)) {
        await sleepBackoff(attempt, input.signal);
        continue;
      }
      throw r2Error(`R2 下载失败：系统错误 ${systemErrorCode(error)}`);
    } finally {
      clearTimeout(firstByteTimer);
    }
    if (response.status >= 500) {
      await response.body?.cancel().catch(() => undefined);
      if (attempt < R2_MAX_ATTEMPTS - 1) {
        await sleepBackoff(attempt, input.signal);
        continue;
      }
      throw r2Error(`R2 下载失败：HTTP ${response.status}`);
    }
    if (!response.ok || !response.body) {
      throw r2Error(
        `R2 下载失败：HTTP ${response.status}`,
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
        throw r2Error(
          'R2 下载大小与 HEAD 不一致',
          'MEDIA_SOURCE_SIZE_MISMATCH'
        );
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
    try {
      await pipeline(streams as any, {
        signal: attemptSignal(input.signal, downloadBudgetMs),
      });
    } catch (error) {
      await response.body?.cancel().catch(() => undefined);
      const userAborted = userAbortReason(input.signal);
      if (userAborted) throw userAborted;
      if (isRetryableNetworkError(error)) {
        if (attempt < R2_MAX_ATTEMPTS - 1) {
          await sleepBackoff(attempt, input.signal);
          continue;
        }
        throw r2Error(`R2 下载失败：系统错误 ${systemErrorCode(error)}`);
      }
      throw error;
    }
    if (
      expectedSizeBytes !== undefined &&
      expectedSizeBytes !== null &&
      downloadedBytes !== expectedSizeBytes
    ) {
      throw r2Error('R2 下载大小与 HEAD 不一致', 'MEDIA_SOURCE_SIZE_MISMATCH');
    }
    return;
  }
}

export async function readR2ObjectText(input: {
  bucketClass: R2BucketClass;
  key: string;
  signal?: AbortSignal;
}) {
  const { url } = objectUrl(input.bucketClass, input.key);
  const response = await fetchS3WithRetry({
    bucketClass: input.bucketClass,
    stage: 'R2 读取',
    signal: input.signal,
    buildRequest: (signal) => new Request(url, { method: 'GET', signal }),
  });
  if (!response.ok) {
    throw r2Error(
      `R2 读取失败：HTTP ${response.status}`,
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
