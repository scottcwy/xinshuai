import { useCallback, useMemo, useState } from 'react';

import { apiPost } from '@/lib/api-client';
import { sliceUploadToCos } from '@/lib/cos-client';

export const VIDEO_MAX_COUNT = 5;
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const VIDEO_TOTAL_BYTES = 500 * 1024 * 1024;
export const NON_VIDEO_MAX_COUNT = 5;
export const NON_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const NON_VIDEO_TOTAL_BYTES = 50 * 1024 * 1024;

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

export type UploadScope =
  | { scope: 'admin'; courseId: string; assignmentId: string }
  | { scope: 'learner'; assignmentId: string };

export type UploadItem = {
  localId: string;
  file: File;
  kind: 'video' | 'nonVideo';
  status: 'uploading' | 'ready' | 'error' | 'cancelled';
  progress: number;
  assetId?: string;
  message?: string;
  abort?: AbortController;
};

export type UploadValidationError = {
  code:
    | 'too-many-video'
    | 'video-too-large'
    | 'video-total-too-large'
    | 'too-many-non-video'
    | 'file-too-large'
    | 'total-too-large'
    | 'type-not-allowed';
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
  const videos = next.filter((item) => item.kind === 'video');
  const nonVideos = next.filter((item) => item.kind === 'nonVideo');
  if (videos.length > VIDEO_MAX_COUNT) {
    return {
      code: 'too-many-video',
      message: `视频最多 ${VIDEO_MAX_COUNT} 个`,
    };
  }
  if (nonVideos.length > NON_VIDEO_MAX_COUNT) {
    return {
      code: 'too-many-non-video',
      message: `图片和附件合计最多 ${NON_VIDEO_MAX_COUNT} 个`,
    };
  }
  let videoTotal = 0;
  let nonVideoTotal = 0;
  for (const item of next) {
    if (item.kind === 'video') {
      if (item.file.size > VIDEO_MAX_BYTES) {
        return {
          code: 'video-too-large',
          message: `${item.file.name} 超过单视频 500 MB 限制`,
        };
      }
      videoTotal += item.file.size;
    } else {
      if (item.file.size > NON_VIDEO_MAX_BYTES) {
        return {
          code: 'file-too-large',
          message: `${item.file.name} 超过单文件 50 MB 限制`,
        };
      }
      nonVideoTotal += item.file.size;
    }
  }
  if (videoTotal > VIDEO_TOTAL_BYTES) {
    return {
      code: 'video-total-too-large',
      message: '视频合计不得超过 500 MB',
    };
  }
  if (nonVideoTotal > NON_VIDEO_TOTAL_BYTES) {
    return { code: 'total-too-large', message: '图片和附件合计不得超过 50 MB' };
  }
  for (const item of next) {
    const ext = extensionOf(item.file.name);
    if (item.kind === 'video') {
      if (
        !ALLOWED_VIDEO_MIMES.has(item.file.type) &&
        !ALLOWED_VIDEO_EXTENSIONS.has(ext)
      ) {
        return {
          code: 'type-not-allowed',
          message: `${item.file.name} 仅支持 MP4/WebM 视频`,
        };
      }
    } else if (!ALLOWED_NON_VIDEO_MIMES.has(item.file.type)) {
      return {
        code: 'type-not-allowed',
        message: `${item.file.name} 格式不支持`,
      };
    }
  }
  return null;
}

function mediaBaseUrl(scope: UploadScope) {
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
  const result = await apiPost<{ asset: { id: string } }>(
    mediaBaseUrl(scope),
    form,
    { headers: { 'Idempotency-Key': crypto.randomUUID() }, signal }
  );
  onProgress(100);
  return result.asset.id;
}

async function uploadVideo(
  scope: UploadScope,
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal
) {
  const base = mediaBaseUrl(scope);
  const authorization = await apiPost<{
    sessionId: string;
    assetId: string;
    key: string;
    bucket: string;
    region: string;
    credentials: { tmpSecretId: string; tmpSecretKey: string; token: string };
  }>(`${base}/video/authorize`, {
    filename: file.name,
    mimeType: file.type || 'video/mp4',
    sizeBytes: file.size,
  });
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
  } catch (error) {
    await apiPost(`${base}/video/cancel`, {
      sessionId: authorization.sessionId,
      reason:
        error instanceof DOMException && error.name === 'AbortError'
          ? '用户取消'
          : '上传失败',
    }).catch(() => undefined);
    throw error;
  }
  await apiPost(`${base}/video/confirm`, {
    sessionId: authorization.sessionId,
  });
  return authorization.assetId;
}

export function useAssignmentMediaUpload(scope: UploadScope) {
  const [uploads, setUploads] = useState<UploadItem[]>([]);

  /** Uploads files and resolves with the assetIds that became ready. */
  const addFiles = useCallback(
    async (files: File[]): Promise<string[]> => {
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
          { localId, file, kind, status: 'uploading', progress: 0, abort },
        ]);
        try {
          const assetId =
            kind === 'video'
              ? await uploadVideo(
                  scope,
                  file,
                  (progress) => {
                    setUploads((current) =>
                      current.map((item) =>
                        item.localId === localId ? { ...item, progress } : item
                      )
                    );
                  },
                  abort.signal
                )
              : await uploadNonVideo(
                  scope,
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
          readyIds.push(assetId);
          setUploads((current) =>
            current.map((item) =>
              item.localId === localId
                ? { ...item, status: 'ready', progress: 100, assetId }
                : item
            )
          );
        } catch (error) {
          if (abort.signal.aborted) {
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

  const removeUpload = useCallback(
    async (localId: string) => {
      const item = uploads.find((entry) => entry.localId === localId);
      if (!item) return;
      item.abort?.abort();
      setUploads((current) =>
        current.filter((entry) => entry.localId !== localId)
      );
    },
    [uploads]
  );

  const retryUpload = useCallback(
    async (localId: string) => {
      const item = uploads.find((entry) => entry.localId === localId);
      if (!item) return;
      await removeUpload(localId);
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
        (item) => item.status === 'uploading' || item.status === 'error'
      ),
    [uploads]
  );

  return {
    uploads,
    addFiles,
    removeUpload,
    retryUpload,
    readyAssetIds,
    hasPendingUploads,
  };
}
