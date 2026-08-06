/**
 * Browser-side Tencent COS slice upload (frozen spec §10). The server issues
 * short-lived STS credentials bound to one object key; the permanent
 * SecretId/SecretKey never appear on the client.
 */
export type CosUploadCredentials = {
  tmpSecretId: string;
  tmpSecretKey: string;
  token: string;
};

export type CosSliceUploadOptions = {
  bucket: string;
  region: string;
  key: string;
  credentials: CosUploadCredentials;
  expiresAt?: string;
  file: File;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

export type CosSliceUploadResult = {
  location?: string;
  statusCode?: number;
};

export class CosUploadError extends Error {
  constructor(
    public readonly code: 'COS_UPLOAD_FAILED' | 'MEDIA_UPLOAD_SESSION_EXPIRED',
    message: string,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = 'CosUploadError';
  }
}

export class CosUploadExpiredError extends CosUploadError {
  constructor() {
    super('MEDIA_UPLOAD_SESSION_EXPIRED', '视频上传授权已过期，请重新发起上传');
    this.name = 'CosUploadExpiredError';
  }
}

export function assertCosUploadNotExpired(
  expiresAt: string,
  now = Date.now(),
  skewMs = 30_000
) {
  const expiresAtMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now + skewMs) {
    throw new CosUploadExpiredError();
  }
}

export function isCosUploadExpiredError(error: unknown) {
  return (
    error instanceof CosUploadExpiredError ||
    (error instanceof CosUploadError &&
      error.code === 'MEDIA_UPLOAD_SESSION_EXPIRED')
  );
}

function providerErrorText(error: unknown) {
  if (!error || typeof error !== 'object') {
    return error instanceof Error ? error.message : String(error ?? '');
  }
  const value = error as Record<string, unknown>;
  const nested = value.error;
  const nestedValues =
    nested && typeof nested === 'object'
      ? [
          (nested as Record<string, unknown>).code,
          (nested as Record<string, unknown>).Code,
          (nested as Record<string, unknown>).statusCode,
          (nested as Record<string, unknown>).message,
          (nested as Record<string, unknown>).Message,
        ]
      : [nested];
  return [
    value.code,
    value.Code,
    value.statusCode,
    value.message,
    value.Message,
    ...nestedValues,
  ]
    .filter((part) => part != null)
    .map(String)
    .join(' ')
    .toLowerCase();
}

function isProviderExpiry(error: unknown) {
  const text = providerErrorText(error).replace(/[\s_-]+/g, '');
  return /expired|invalidtoken|requestexpired|securitytoken.*invalid/.test(
    text
  );
}

function toCosUploadError(error: unknown) {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return error;
  }
  if (error instanceof CosUploadError) return error;
  if (isProviderExpiry(error)) {
    return new CosUploadError(
      'MEDIA_UPLOAD_SESSION_EXPIRED',
      '视频上传授权已过期，请重新发起上传',
      error
    );
  }
  return new CosUploadError(
    'COS_UPLOAD_FAILED',
    '视频上传失败，请检查网络连接后重试',
    error
  );
}

function abortError() {
  return new DOMException('upload aborted', 'AbortError');
}

export async function sliceUploadToCos(
  options: CosSliceUploadOptions
): Promise<CosSliceUploadResult> {
  if (options.expiresAt) assertCosUploadNotExpired(options.expiresAt);
  if (options.signal?.aborted) throw abortError();

  const { default: COS } = await import('cos-js-sdk-v5');
  if (options.signal?.aborted) throw abortError();
  const expiresAt = options.expiresAt
    ? Math.floor(Date.parse(options.expiresAt) / 1000)
    : Math.floor(Date.now() / 1000) + 7200;
  const cos = new COS({
    getAuthorization: ((
      _options: unknown,
      callback: (data: unknown) => void
    ) => {
      callback({
        TmpSecretId: options.credentials.tmpSecretId,
        TmpSecretKey: options.credentials.tmpSecretKey,
        SecurityToken: options.credentials.token,
        StartTime: Math.floor(Date.now() / 1000) - 60,
        ExpiredTime: expiresAt,
      });
    }) as never,
  });

  return new Promise<CosSliceUploadResult>((resolve, reject) => {
    let taskId: string | undefined;
    let settled = false;

    const cleanup = () => {
      options.signal?.removeEventListener('abort', onAbort);
    };
    const finishResolve = (data: CosSliceUploadResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data);
    };
    const finishReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const cancelTask = (id: string | undefined) => {
      if (!id) return;
      try {
        cos.cancelTask(id);
      } catch {
        // Task cancellation is best-effort; the API cancel closes the session.
      }
    };
    const onAbort = () => {
      cancelTask(taskId);
      finishReject(abortError());
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      cos.sliceUploadFile(
        {
          Bucket: options.bucket,
          Region: options.region,
          Key: options.key,
          Body: options.file,
          ChunkSize: 8 * 1024 * 1024,
          AsyncLimit: 3,
          onTaskReady: (id: string) => {
            taskId = id;
            if (options.signal?.aborted) cancelTask(id);
          },
          onProgress: (info: { percent?: number }) => {
            options.onProgress?.(Math.round((info.percent || 0) * 100));
          },
        },
        (error: unknown, data: CosSliceUploadResult) => {
          if (error) finishReject(toCosUploadError(error));
          else finishResolve(data || {});
        }
      );
    } catch (error) {
      finishReject(toCosUploadError(error));
    }
  });
}
