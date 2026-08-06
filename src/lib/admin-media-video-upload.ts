import {
  assertCosUploadNotExpired,
  isCosUploadExpiredError,
  type CosUploadCredentials,
} from '@/lib/cos-client';

export type AdminVideoAuthorization = {
  sessionId: string;
  assetId: string;
  key: string;
  bucket: string;
  region: string;
  credentials: CosUploadCredentials;
  expiresAt: string;
};

export type AdminVideoAuthorizeRequest = {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  title: string;
  idempotencyKey: string;
};

export type AdminVideoUploadPhase =
  | 'authorizing'
  | 'uploading'
  | 'confirming'
  | 'processing';

export type AdminVideoUploadProgress = {
  phase: AdminVideoUploadPhase;
  percent: number;
};

export type AdminVideoAsset = {
  id: string;
  kind: 'video';
  status: 'processing';
  mimeType: string;
  [key: string]: unknown;
};

export interface AdminVideoUploadDependencies {
  authorize: (
    body: AdminVideoAuthorizeRequest,
    signal: AbortSignal
  ) => Promise<unknown>;
  uploadToCos: (input: {
    authorization: AdminVideoAuthorization;
    file: File;
    signal: AbortSignal;
    onProgress: (percent: number) => void;
  }) => Promise<unknown>;
  confirm: (
    body: { sessionId: string },
    signal: AbortSignal
  ) => Promise<unknown>;
  cancel: (body: { sessionId: string; reason: string }) => Promise<unknown>;
}

export type AdminVideoUploadInput = {
  file: File;
  title: string;
  idempotencyKey: string;
  signal: AbortSignal;
  onProgress?: (progress: AdminVideoUploadProgress) => void;
  dependencies: AdminVideoUploadDependencies;
};

export type AdminVideoUploadResult = {
  assetId: string;
  asset: AdminVideoAsset;
  authorization: AdminVideoAuthorization;
};

type RecordValue = Record<string, unknown>;

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
}

function requiredString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null;
}

function abortError() {
  return new DOMException('upload aborted', 'AbortError');
}

function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw abortError();
}

function normalizeMimeType(value: unknown) {
  return typeof value === 'string'
    ? value.split(';', 1)[0].trim().toLowerCase()
    : '';
}

export function assertAdminVideoAuthorization(
  input: unknown
): AdminVideoAuthorization {
  const value = asRecord(input);
  const credentials = asRecord(value.credentials);
  const parsed = {
    sessionId: requiredString(value.sessionId),
    assetId: requiredString(value.assetId),
    key: requiredString(value.key),
    bucket: requiredString(value.bucket),
    region: requiredString(value.region),
    tmpSecretId: requiredString(credentials.tmpSecretId),
    tmpSecretKey: requiredString(credentials.tmpSecretKey),
    token: requiredString(credentials.token),
    expiresAt: requiredString(value.expiresAt),
  };

  if (
    !parsed.sessionId ||
    !parsed.assetId ||
    !parsed.key ||
    !parsed.bucket ||
    !parsed.region ||
    !parsed.tmpSecretId ||
    !parsed.tmpSecretKey ||
    !parsed.token ||
    !parsed.expiresAt ||
    Number.isNaN(Date.parse(parsed.expiresAt))
  ) {
    throw new Error('视频上传授权响应无效，请重新发起上传');
  }

  return {
    sessionId: parsed.sessionId,
    assetId: parsed.assetId,
    key: parsed.key,
    bucket: parsed.bucket,
    region: parsed.region,
    credentials: {
      tmpSecretId: parsed.tmpSecretId,
      tmpSecretKey: parsed.tmpSecretKey,
      token: parsed.token,
    },
    expiresAt: parsed.expiresAt,
  };
}

export function assertAdminVideoConfirmResponse(
  input: unknown,
  expectedMimeType: string
): AdminVideoAsset {
  const asset = asRecord(asRecord(input).asset);
  const responseMimeType = normalizeMimeType(asset.mimeType);
  const expected = normalizeMimeType(expectedMimeType);

  if (
    !requiredString(asset.id) ||
    asset.kind !== 'video' ||
    asset.status !== 'processing' ||
    !expected ||
    responseMimeType !== expected
  ) {
    throw new Error('视频已上传，但资产尚未进入处理中状态');
  }

  return {
    ...asset,
    id: asset.id as string,
    kind: 'video',
    status: 'processing',
    mimeType: asset.mimeType as string,
  };
}

function cancelReason(error: unknown, signal: AbortSignal) {
  if (
    signal.aborted ||
    (error instanceof DOMException && error.name === 'AbortError')
  ) {
    return '用户取消';
  }
  if (isCosUploadExpiredError(error)) return '授权过期';
  return '上传失败';
}

export async function uploadAdminVideo(
  input: AdminVideoUploadInput
): Promise<AdminVideoUploadResult> {
  let authorization: AdminVideoAuthorization | null = null;
  let confirmed = false;
  const report = (progress: AdminVideoUploadProgress) => {
    input.onProgress?.(progress);
  };

  try {
    throwIfAborted(input.signal);
    report({ phase: 'authorizing', percent: 0 });
    authorization = assertAdminVideoAuthorization(
      await input.dependencies.authorize(
        {
          filename: input.file.name,
          mimeType: input.file.type || 'video/mp4',
          sizeBytes: input.file.size,
          title: input.title,
          idempotencyKey: input.idempotencyKey,
        },
        input.signal
      )
    );
    assertCosUploadNotExpired(authorization.expiresAt);
    throwIfAborted(input.signal);

    report({ phase: 'uploading', percent: 0 });
    await input.dependencies.uploadToCos({
      authorization,
      file: input.file,
      signal: input.signal,
      onProgress: (percent) =>
        report({
          phase: 'uploading',
          percent: Math.min(100, Math.max(0, Math.round(percent))),
        }),
    });
    throwIfAborted(input.signal);

    report({ phase: 'confirming', percent: 100 });
    const response = await input.dependencies.confirm(
      { sessionId: authorization.sessionId },
      input.signal
    );
    const asset = assertAdminVideoConfirmResponse(
      response,
      input.file.type || 'video/mp4'
    );
    confirmed = true;
    report({ phase: 'processing', percent: 100 });
    return { assetId: asset.id, asset, authorization };
  } catch (error) {
    if (authorization && !confirmed) {
      await input.dependencies
        .cancel({
          sessionId: authorization.sessionId,
          reason: cancelReason(error, input.signal),
        })
        .catch(() => undefined);
    }
    throw error;
  }
}
