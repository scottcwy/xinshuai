import { useCallback, useMemo, useState } from 'react';

import { apiDelete, apiGet, apiPost } from '@/lib/api-client';
import { sliceUploadToCos } from '@/lib/cos-client';

export const ASSIGNMENT_MEDIA_MAX_COUNT = 100;
export const ASSIGNMENT_MEDIA_TOTAL_BYTES = 1 * 1024 * 1024 * 1024;
/** 与 src/modules/assignments/policy.ts 同步（assignment-media-lifecycle-fix-v1 §4.4）。 */
export const ASSIGNMENT_DOC_SCHEMA_VERSION = 2;

export const ALLOWED_VIDEO_EXTENSIONS = new Set(['mp4', 'webm']);
export const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);
export const ALLOWED_NON_VIDEO_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
]);
const MIME_EXTENSIONS: Record<string, readonly string[]> = {
  'video/mp4': ['mp4'],
  'video/webm': ['webm'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
    'docx',
  ],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': [
    'pptx',
  ],
  'text/plain': ['txt'],
  'text/csv': ['csv'],
};

export type UploadScope =
  | { scope: 'admin'; courseId: string; assignmentId: string }
  | { scope: 'learner'; assignmentId: string };

export type UploadItem = {
  localId: string;
  file: File;
  kind: 'video' | 'nonVideo';
  status: 'uploading' | 'processing' | 'ready' | 'error' | 'cancelled';
  progress: number;
  assetId?: string;
  message?: string;
  abort?: AbortController;
  /** Scope used for this upload; learner scope only exposes cancel-processing. */
  scope?: UploadScope;
};

type AssignmentUploadResponse = {
  asset?: {
    id?: unknown;
    kind?: unknown;
    status?: unknown;
    mimeType?: unknown;
    errorCode?: unknown;
    errorMessage?: unknown;
  };
};

type AssignmentVideoAuthorization = {
  sessionId: string;
  assetId: string;
  key: string;
  bucket: string;
  region: string;
  credentials: {
    tmpSecretId: string;
    tmpSecretKey: string;
    token: string;
  };
};

type AssignmentVideoConfirm = {
  assetId: string;
  status: 'processing';
};

export function assertAssignmentVideoAuthorization(
  input: unknown
): AssignmentVideoAuthorization {
  const value =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const credentials =
    value.credentials &&
    typeof value.credentials === 'object' &&
    !Array.isArray(value.credentials)
      ? (value.credentials as Record<string, unknown>)
      : {};
  const fields = [
    value.sessionId,
    value.assetId,
    value.key,
    value.bucket,
    value.region,
  ];
  if (!fields.every((field) => typeof field === 'string' && field.trim())) {
    throw new Error('视频上传授权响应无效，请重新发起上传');
  }
  if (value.provider !== undefined && value.provider !== 'cos') {
    throw new Error('视频上传授权响应无效，请重新发起上传');
  }
  if (
    ![
      credentials.tmpSecretId,
      credentials.tmpSecretKey,
      credentials.token,
    ].every((field) => typeof field === 'string' && field.trim())
  ) {
    throw new Error('视频上传授权响应无效，请重新发起上传');
  }
  return input as AssignmentVideoAuthorization;
}

export function assertAssignmentVideoConfirmResponse(
  input: unknown,
  expectedMimeType: string,
  expectedAssetId?: string
): AssignmentVideoConfirm {
  const value =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const asset =
    value.asset &&
    typeof value.asset === 'object' &&
    !Array.isArray(value.asset)
      ? (value.asset as Record<string, unknown>)
      : {};
  const expected = normalizeMimeType(expectedMimeType);
  const responseMimeType =
    typeof asset.mimeType === 'string' ? normalizeMimeType(asset.mimeType) : '';
  if (
    typeof asset.id !== 'string' ||
    !asset.id.trim() ||
    (expectedAssetId && asset.id !== expectedAssetId) ||
    asset.kind !== 'video' ||
    asset.status !== 'processing' ||
    !expected ||
    responseMimeType !== expected
  ) {
    throw new Error('视频已上传，但资产尚未进入处理中状态');
  }
  return { assetId: asset.id, status: 'processing' };
}

function normalizeMimeType(value: string) {
  return value.split(';', 1)[0].trim().toLowerCase();
}

export function assertAssignmentUploadReady(
  result: unknown,
  expected: { kind: 'image' | 'attachment' | 'video'; mimeType: string }
) {
  const asset = (result as AssignmentUploadResponse | null)?.asset;
  const expectedMimeType = normalizeMimeType(expected.mimeType);
  const responseMimeType =
    typeof asset?.mimeType === 'string'
      ? normalizeMimeType(asset.mimeType)
      : '';
  if (
    typeof asset?.id !== 'string' ||
    !asset.id ||
    asset.kind !== expected.kind ||
    asset.status !== 'ready' ||
    responseMimeType !== expectedMimeType
  ) {
    const message =
      typeof asset?.errorMessage === 'string' && asset.errorMessage.trim()
        ? asset.errorMessage
        : typeof asset?.errorCode === 'string' && asset.errorCode.trim()
          ? asset.errorCode
          : '媒体上传未完成，请检查文件类型后重试';
    throw new Error(message);
  }
  return asset.id;
}

export type UploadValidationError = {
  code: 'too-many' | 'total-too-large' | 'type-not-allowed';
  message: string;
};

function extensionOf(name: string) {
  return name.toLowerCase().split('.').pop() || '';
}

export function validateAssignmentUploads(
  current: UploadItem[],
  files: File[]
): UploadValidationError | null {
  const next = [
    ...current,
    ...files.map((file) => ({
      file,
      kind: file.type.startsWith('video/')
        ? ('video' as const)
        : ('nonVideo' as const),
    })),
  ];
  if (next.length > ASSIGNMENT_MEDIA_MAX_COUNT) {
    return {
      code: 'too-many',
      message: `作业媒体最多 ${ASSIGNMENT_MEDIA_MAX_COUNT} 个`,
    };
  }
  let totalBytes = 0;
  for (const item of next) {
    totalBytes += item.file.size;
  }
  if (totalBytes > ASSIGNMENT_MEDIA_TOTAL_BYTES) {
    return {
      code: 'total-too-large',
      message: '作业媒体合计不得超过 1 GB',
    };
  }
  for (const item of next) {
    const ext = extensionOf(item.file.name);
    const mimeType = normalizeMimeType(item.file.type);
    const extensions = MIME_EXTENSIONS[mimeType];
    if (item.kind === 'video') {
      if (
        !ALLOWED_VIDEO_MIMES.has(mimeType) ||
        !ALLOWED_VIDEO_EXTENSIONS.has(ext) ||
        !extensions?.includes(ext)
      ) {
        return {
          code: 'type-not-allowed',
          message: `${item.file.name} 仅支持 MP4/WebM 视频`,
        };
      }
    } else if (
      !ALLOWED_NON_VIDEO_MIMES.has(mimeType) ||
      !extensions?.includes(ext)
    ) {
      return {
        code: 'type-not-allowed',
        message: `${item.file.name} 格式不支持`,
      };
    }
  }
  return null;
}
export const ASSIGNMENT_VIDEO_READY_POLL_INTERVAL_MS = 3_000;
export const ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60 * 60 * 1000;
/** 状态级看门狗（SPC R2-c）：confirm 请求挂起时兜底进入失败态。 */
export const UPLOAD_CONFIRM_WATCHDOG_MS = 60 * 1000;

/** 用户主动取消处理中任务的稳定错误码（media-task-cancel-v1 §2.1）。 */
export const MEDIA_JOB_CANCELLED = 'MEDIA_JOB_CANCELLED';

function assignmentVideoStatusUrl(scope: UploadScope, assetId: string) {
  return `${mediaBaseUrl(scope)}/${assetId}/status`;
}

/**
 * Polls the assignment media status endpoint until the video asset becomes
 * ready (or fails/times out). The uploader owns the asset, so the status
 * route resolves even before the assignment version is saved.
 */
export async function waitForAssignmentVideoReady(
  scope: UploadScope,
  assetId: string,
  options?: { signal?: AbortSignal; intervalMs?: number; timeoutMs?: number }
): Promise<void> {
  const intervalMs =
    options?.intervalMs ?? ASSIGNMENT_VIDEO_READY_POLL_INTERVAL_MS;
  const timeoutMs = options?.timeoutMs ?? ASSIGNMENT_VIDEO_READY_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (options?.signal?.aborted) {
      throw new DOMException('upload aborted', 'AbortError');
    }
    const result = await apiGet<{
      asset?: {
        status?: string;
        errorCode?: string;
        errorMessage?: string;
      };
    }>(assignmentVideoStatusUrl(scope, assetId));
    const status = result?.asset?.status;
    if (status === 'ready') return;
    if (status === 'failed') {
      if (result.asset?.errorCode === MEDIA_JOB_CANCELLED) {
        // 用户已主动取消：立即停止轮询，由调用方显示"已取消"。
        throw Object.assign(new Error('视频处理已取消'), {
          code: MEDIA_JOB_CANCELLED,
        });
      }
      throw new Error(
        result.asset?.errorMessage ||
          result.asset?.errorCode ||
          '视频处理失败，请重试'
      );
    }
    if (Date.now() >= deadline) {
      throw new Error('视频处理超时，请稍后重试');
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/**
 * 作业端取消处理中任务：POST /api/me/assignments/{assignmentId}/media/{assetId}/cancel-processing。
 * 仅取消 confirm 之后进入 processing 的视频；上传阶段仍走 sessionId cancel。
 */
export async function cancelAssignmentVideoProcessing(
  scope: UploadScope,
  assetId: string,
  reason?: string
): Promise<void> {
  await apiPost(
    `${mediaBaseUrl(scope)}/${encodeURIComponent(assetId)}/cancel-processing`,
    { reason }
  );
}

/**
 * 作业域删除上传的媒体资产（assignment-media-lifecycle-fix-v1 §4.1）：
 * admin 走 /api/admin/courses/{courseId}/assignments/{assignmentId}/media/{assetId}，
 * learner 走 /api/me/assignments/{assignmentId}/media/{assetId}。
 */
export async function deleteAssignmentMediaUpload(
  scope: UploadScope,
  assetId: string
): Promise<void> {
  await apiDelete(`${mediaBaseUrl(scope)}/${encodeURIComponent(assetId)}`);
}

/** 作业域管理端取消处理中视频（assignment-media-lifecycle-fix-v1 §4.5）。 */
export async function cancelAdminAssignmentVideoProcessing(
  scope: UploadScope,
  assetId: string,
  reason?: string
): Promise<void> {
  if (scope.scope !== 'admin') {
    throw new Error('当前作用域不支持管理端取消');
  }
  await apiPost(
    `${mediaBaseUrl(scope)}/${encodeURIComponent(assetId)}/cancel-processing`,
    { reason }
  );
}

function mediaBaseUrl(scope: UploadScope) {
  if (
    !scope.assignmentId.trim() ||
    (scope.scope === 'admin' && !scope.courseId.trim())
  ) {
    throw new Error('媒体上传需要有效的作业上下文，请先创建草稿');
  }
  return scope.scope === 'admin'
    ? `/api/admin/courses/${scope.courseId}/assignments/${scope.assignmentId}/media`
    : `/api/me/assignments/${scope.assignmentId}/media`;
}

async function uploadNonVideo(
  scope: UploadScope,
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal
) {
  const form = new FormData();
  form.append('file', file);
  const result = await apiPost<AssignmentUploadResponse>(
    mediaBaseUrl(scope),
    form,
    { headers: { 'Idempotency-Key': crypto.randomUUID() }, signal }
  );
  const assetId = assertAssignmentUploadReady(result, {
    kind: file.type.startsWith('image/') ? 'image' : 'attachment',
    mimeType: file.type,
  });
  onProgress(100);
  return assetId;
}

/**
 * confirm 请求的状态级看门狗（SPC R2-c）：请求级 30s 超时由 api-client 保证，
 * 此处 60s 为兜底，确保 confirm 挂起时上传项最迟 60s 内进入失败态，
 * 并走 uploadVideo 既有的未确认会话清理（video/cancel）。
 */
async function withConfirmWatchdog<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('视频上传确认超时，请移除后重试')),
          UPLOAD_CONFIRM_WATCHDOG_MS
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function uploadVideo(
  scope: UploadScope,
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
  onProcessing?: (assetId: string) => void
): Promise<AssignmentUploadResult> {
  const base = mediaBaseUrl(scope);
  const authorization = assertAssignmentVideoAuthorization(
    await apiPost<unknown>(`${base}/video/authorize`, {
      filename: file.name,
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
    })
  );
  let confirmed = false;
  try {
    await sliceUploadToCos({
      bucket: authorization.bucket,
      region: authorization.region,
      key: authorization.key,
      credentials: authorization.credentials,
      file,
      onProgress,
      signal,
    });
    const result = await withConfirmWatchdog(
      apiPost<AssignmentUploadResponse>(`${base}/video/confirm`, {
        sessionId: authorization.sessionId,
      })
    );
    confirmed = true;
    const confirmResult = assertAssignmentVideoConfirmResponse(
      result,
      file.type || 'video/mp4',
      authorization.assetId
    );
    // confirm 后立即进入 processing（轮询期间可取消），而非等 ready 才更新。
    onProcessing?.(confirmResult.assetId);
    await waitForAssignmentVideoReady(scope, confirmResult.assetId, { signal });
    return { assetId: confirmResult.assetId, status: 'ready' };
  } catch (error) {
    if (!confirmed) {
      await apiPost(`${base}/video/cancel`, {
        sessionId: authorization.sessionId,
        reason:
          error instanceof DOMException && error.name === 'AbortError'
            ? '用户取消'
            : '上传失败',
      }).catch(() => undefined);
    }
    throw error;
  }
}

type AssignmentUploadResult = {
  assetId: string;
  status: 'processing' | 'ready';
};

async function uploadNonVideoResult(
  scope: UploadScope,
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal
): Promise<AssignmentUploadResult> {
  return {
    assetId: await uploadNonVideo(scope, file, onProgress, signal),
    status: 'ready',
  };
}

export function useAssignmentMediaUpload(scope: UploadScope | null) {
  const [uploads, setUploads] = useState<UploadItem[]>([]);

  /** Uploads files and resolves with the assetIds that became ready. */
  const addFiles = useCallback(
    async (files: File[], scopeOverride?: UploadScope): Promise<string[]> => {
      const activeScope = scopeOverride ?? scope;
      if (!activeScope) {
        throw new Error('媒体上传需要有效的作业上下文，请先创建草稿');
      }
      const validation = validateAssignmentUploads(uploads, files);
      if (validation) {
        throw validation;
      }
      const readyIds: string[] = [];
      for (const file of files) {
        const localId = crypto.randomUUID();
        const abort = new AbortController();
        const kind = file.type.startsWith('video/') ? 'video' : 'nonVideo';
        setUploads((current) => [
          ...current,
          {
            localId,
            file,
            kind,
            status: 'uploading',
            progress: 0,
            abort,
            scope: activeScope,
          },
        ]);
        try {
          const uploadResult: AssignmentUploadResult =
            kind === 'video'
              ? await uploadVideo(
                  activeScope,
                  file,
                  (progress) => {
                    setUploads((current) =>
                      current.map((item) =>
                        item.localId === localId ? { ...item, progress } : item
                      )
                    );
                  },
                  abort.signal,
                  (assetId) => {
                    setUploads((current) =>
                      current.map((item) =>
                        item.localId === localId
                          ? { ...item, status: 'processing', assetId }
                          : item
                      )
                    );
                  }
                )
              : await uploadNonVideoResult(
                  activeScope,
                  file,
                  (progress) => {
                    setUploads((current) =>
                      current.map((item) =>
                        item.localId === localId ? { ...item, progress } : item
                      )
                    );
                  },
                  abort.signal
                );
          if (uploadResult.status === 'ready') {
            readyIds.push(uploadResult.assetId);
          }
          setUploads((current) =>
            current.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: uploadResult.status,
                    progress: 100,
                    assetId: uploadResult.assetId,
                  }
                : item
            )
          );
        } catch (error) {
          if (
            abort.signal.aborted ||
            (error as { code?: string })?.code === MEDIA_JOB_CANCELLED
          ) {
            setUploads((current) =>
              current.map((item) =>
                item.localId === localId
                  ? { ...item, status: 'cancelled', message: '已取消' }
                  : item
              )
            );
          } else {
            setUploads((current) =>
              current.map((item) =>
                item.localId === localId
                  ? {
                      ...item,
                      status: 'error',
                      message:
                        (error as { message?: string }).message || '上传失败',
                    }
                  : item
              )
            );
          }
        }
      }
      return readyIds;
    },
    [scope, uploads]
  );

  /**
   * 移除上传项：ready/error 且已有 assetId 时调用作业域 DELETE 真删资产（成功后
   * 返回 assetId 供编辑器同步移除正文节点）；无 assetId（上传未落库）或
   * skipRemote（重试前）只做本地移除。删除失败保留行并向上抛错。
   */
  const removeUpload = useCallback(
    async (
      localId: string,
      options?: { skipRemote?: boolean }
    ): Promise<{ localId: string; assetId?: string } | undefined> => {
      const item = uploads.find((entry) => entry.localId === localId);
      if (!item) return undefined;
      const dropLocal = () => {
        item.abort?.abort();
        setUploads((current) =>
          current.filter((entry) => entry.localId !== localId)
        );
      };
      if (options?.skipRemote || !item.assetId || !item.scope) {
        dropLocal();
        return { localId, assetId: item.assetId };
      }
      await deleteAssignmentMediaUpload(item.scope, item.assetId);
      dropLocal();
      return { localId, assetId: item.assetId };
    },
    [uploads]
  );

  /** 取消 confirm 后处理中的视频：调作业端接口并停止本地轮询。 */
  const cancelProcessing = useCallback(
    async (localId: string) => {
      const item = uploads.find((entry) => entry.localId === localId);
      if (!item || !item.assetId) {
        throw new Error('当前项不处于可取消状态');
      }
      if (item.status !== 'processing' && item.status !== 'error') {
        throw new Error('当前项不处于可取消状态');
      }
      if (!item.scope) {
        throw new Error('当前作用域不支持取消处理');
      }
      // learner 走既有作业端端点；admin 走作业域管理端端点（lifecycle-fix-v1 §4.5）。
      if (item.scope.scope === 'learner') {
        await cancelAssignmentVideoProcessing(
          item.scope,
          item.assetId,
          '用户取消'
        );
      } else if (item.scope.scope === 'admin') {
        await cancelAdminAssignmentVideoProcessing(
          item.scope,
          item.assetId,
          '用户取消'
        );
      } else {
        throw new Error('当前作用域不支持取消处理');
      }
      item.abort?.abort();
      // R2-b：error 项取消成功后解除失败态（资产服务端已置 failed+MEDIA_JOB_CANCELLED）。
      if (item.status === 'error') {
        setUploads((current) =>
          current.map((entry) =>
            entry.localId === localId
              ? { ...entry, status: 'cancelled', message: '已取消' }
              : entry
          )
        );
      }
    },
    [uploads]
  );

  const retryUpload = useCallback(
    async (localId: string) => {
      const item = uploads.find((entry) => entry.localId === localId);
      if (!item) return;
      await removeUpload(localId, { skipRemote: true });
      await addFiles([item.file]);
    },
    [uploads, removeUpload, addFiles]
  );

  const readyAssetIds = useMemo(
    () =>
      uploads
        .filter((item) => item.status === 'ready' && item.assetId)
        .map((item) => item.assetId as string),
    [uploads]
  );
  const hasPendingUploads = useMemo(
    () =>
      uploads.some(
        (item) =>
          item.status === 'uploading' ||
          item.status === 'processing' ||
          item.status === 'error'
      ),
    [uploads]
  );

  return {
    uploads,
    addFiles,
    removeUpload,
    retryUpload,
    cancelProcessing,
    readyAssetIds,
    hasPendingUploads,
  };
}
