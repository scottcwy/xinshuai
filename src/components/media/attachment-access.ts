import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { apiPost } from '@/lib/api-client';

/** 单附件 access 响应（作业案例附件，assignment-attachment-preview-v1）。 */
export type AttachmentAccessPayload = {
  inlineUrl: string;
  downloadUrl: string;
  expiresAt: string;
  mimeType: string | null;
  /** 以 asset.kind 为准（image|video|attachment）。 */
  kind: 'image' | 'video' | 'attachment';
  /** deprecated：旧契约字段，保留兼容；渲染以 kind 为准。 */
  type: string;
};

/** 批量端点（media-access-batch-and-rate-limit-v1）每项结构。 */
export type AssignmentMediaAccessItem = {
  id: string;
  kind: 'image' | 'video' | 'attachment';
  mimeType: string | null;
  inlineUrl: string;
  downloadUrl: string;
  expiresAt: string;
};

export type AssignmentMediaAccessBatch = {
  media: AssignmentMediaAccessItem[];
  attachments: AssignmentMediaAccessItem[];
};

/** 与批量 spec 一致的缓存键。 */
export const assignmentMediaAccessKey = (assignmentId: string) =>
  ['assignment-media-access', assignmentId] as const;

/**
 * 凭证是否已过期（含安全余量）。无法解析的 expiresAt 视为过期，
 * 走单端点兜底重新签发，避免复用已失效的签名 URL（R2 403）。
 */
export function isAttachmentAccessExpired(
  expiresAt: string,
  now = Date.now(),
  safetyMs = 60_000
) {
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return true;
  return expires - safetyMs <= now;
}

/**
 * 模式无关：批量缓存命中且未过期直接返回该附件；miss 或已过期返回 null，
 * 由调用方走单端点重新签发。
 */
export function readAttachmentFromBatchCache(
  queryClient: QueryClient,
  assignmentId: string,
  attachmentId: string
): AssignmentMediaAccessItem | null {
  const batch = queryClient.getQueryData<
    AssignmentMediaAccessItem[] | AssignmentMediaAccessBatch
  >(assignmentMediaAccessKey(assignmentId));
  const entries = Array.isArray(batch) ? batch : (batch?.attachments ?? []);
  const item = entries.find((entry) => entry.id === attachmentId);
  if (!item || isAttachmentAccessExpired(item.expiresAt)) return null;
  return item;
}

export function useAttachmentAccess(input: {
  assignmentId: string;
  attachmentId: string;
  mode: 'learner' | 'admin';
  courseId?: string;
  /** false 时不自动请求（如 PDF/附件类型，点击时再取）。 */
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const cached = readAttachmentFromBatchCache(
    queryClient,
    input.assignmentId,
    input.attachmentId
  );
  return useQuery({
    queryKey: [
      'assignment-attachment-access',
      input.mode,
      input.courseId ?? null,
      input.assignmentId,
      input.attachmentId,
    ],
    queryFn: () =>
      input.mode === 'admin'
        ? apiPost<AttachmentAccessPayload>(
            `/api/admin/courses/${encodeURIComponent(input.courseId ?? '')}/assignments/${encodeURIComponent(input.assignmentId)}/assignment-version-attachments/${encodeURIComponent(input.attachmentId)}/access`
          )
        : apiPost<AttachmentAccessPayload>(
            `/api/me/assignment-version-attachments/${encodeURIComponent(input.attachmentId)}/access`
          ),
    enabled: input.enabled !== false && !cached,
    placeholderData: cached ? { ...cached, type: cached.kind } : undefined,
    retry: false,
  });
}
