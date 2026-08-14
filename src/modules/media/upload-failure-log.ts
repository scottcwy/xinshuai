/**
 * media-upload-error-logging-v1：上传失败集中打日志。
 *
 * 只在各 Node 上传路由的失败路径（返回错误响应之前）调用一次，输出单行 JSON
 * 到容器 stdout（console.error），不改变任何业务行为。字段严格白名单：
 * event/code/message/endpointScope/filename/sizeBytes/actorId；不打印请求体、
 * 会话凭证、鉴权信息、令牌与密钥。message/filename 截断防日志膨胀。
 */

export const MESSAGE_MAX_LENGTH = 500;
export const FILENAME_MAX_LENGTH = 200;

export type MediaUploadFailureScope =
  | 'admin-media-assets'
  | 'me-images'
  | 'assignment';

export type MediaUploadFailureContext = {
  error: unknown;
  endpointScope: MediaUploadFailureScope;
  filename: string | null;
  sizeBytes: number | null;
  actorId: string | null;
};

export function logMediaUploadFailure(input: MediaUploadFailureContext) {
  const typed = input.error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'UNKNOWN';
  const rawMessage = typeof typed?.message === 'string' ? typed.message : '';
  const message = rawMessage.slice(0, MESSAGE_MAX_LENGTH);
  const filename = input.filename?.slice(0, FILENAME_MAX_LENGTH) ?? null;
  const sizeBytes =
    typeof input.sizeBytes === 'number' && Number.isFinite(input.sizeBytes)
      ? input.sizeBytes
      : null;
  console.error(
    JSON.stringify({
      event: 'media.upload.failed',
      code,
      message,
      endpointScope: input.endpointScope,
      filename,
      sizeBytes,
      actorId: input.actorId ?? null,
    })
  );
}
