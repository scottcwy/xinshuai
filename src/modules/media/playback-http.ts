const PLAYBACK_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  UNAUTHORIZED: '请先登录',
  FORBIDDEN: '无权执行此操作',
  CSRF_ORIGIN_MISMATCH: '请求来源校验失败',
  NOT_FOUND: '资源不存在',
  COURSE_NOT_PUBLISHED: '课程尚未发布',
  COURSE_ACCESS_REQUIRED: '受限课程需要有效课程访问资格',
  COURSE_ACCESS_POLICY_INVALID: '课程访问策略无效',
  MEDIA_NOT_READY: '媒体尚未准备完成',
  MEDIA_STORAGE_UNAVAILABLE: '媒体对象暂时无法确认',
  PLAYBACK_TOKEN_INVALID: '播放授权无效',
  INTERNAL_ERROR: '服务器内部错误',
};

export function playbackErrorResponse(error: unknown) {
  const typed = error as { code?: unknown } | null;
  const candidate = typeof typed?.code === 'string' ? typed.code : '';
  const code = Object.hasOwn(PLAYBACK_ERROR_MESSAGES, candidate)
    ? candidate
    : 'INTERNAL_ERROR';

  return {
    code,
    message: PLAYBACK_ERROR_MESSAGES[code],
  };
}
