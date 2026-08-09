const ERROR_STATUS: Record<string, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  UNPROCESSABLE_ENTITY: 422,
  VERSION_CONFLICT: 409,
  RESOURCE_IN_USE: 409,
  LAST_ADMIN_REQUIRED: 409,
  SYSTEM_ROLE_IMMUTABLE: 409,
  SYSTEM_ROLE_NAME_IMMUTABLE: 409,
  INVALID_PASSWORD: 403,
  CSRF_ORIGIN_MISMATCH: 403,
  ROLE_NOT_FOUND: 404,
  PERMISSION_NOT_FOUND: 404,
  PASSWORD_REQUIRED: 400,
  PROFILE_NAME_INVALID: 400,
  USER_NOT_FOUND: 404,
  USER_STATUS_INVALID: 400,
  SELF_DEACTIVATION_FORBIDDEN: 409,
  EMAIL_CHANGE_INVALID: 400,
  EMAIL_CHANGE_RATE_LIMITED: 429,
  EMAIL_DELIVERY_UNAVAILABLE: 503,
  EMAIL_CHANGE_LINK_INVALID: 400,
  RESERVED_ROLE_NAME: 400,
  PERMISSION_NOT_REGISTERED: 400,
  INVALID_SYSTEM_ROLE: 400,
  RATE_LIMITED: 429,
  SUBMISSION_CONTENT_REQUIRED: 400,
  SUBMISSION_CONTENT_TOO_LONG: 400,
  SUBMISSION_REVIEW_INVALID: 400,
  SUBMISSION_ATTACHMENT_INVALID: 400,
  PROGRESS_INVALID: 400,
  COURSE_ACCESS_GRANT_INVALID: 400,
  ACCESS_GRANT_STATE_CONFLICT: 409,
  COURSE_ORDER_INVALID: 400,
  COURSE_ORDER_EXTERNAL_TRADE_CONFLICT: 409,
  COURSE_ORDER_STATE_CONFLICT: 409,
  AUDIT_INVALID: 400,
  ALERT_INVALID: 400,
  ALERT_STATE_CONFLICT: 409,
  EXPORT_INVALID: 400,
  COURSE_ACCESS_POLICY_INVALID: 400,
  COURSE_ACCESS_REQUIRED: 403,
  LESSON_LOCKED: 403,
  SUBMISSION_ATTACHMENT_NOT_OWNED: 403,
  ASSIGNMENT_NOT_FOUND: 404,
  ASSIGNMENT_IN_USE: 409,
  ASSIGNMENT_COURSE_CONFLICT: 409,
  ASSIGNMENT_CONTENT_INVALID: 400,
  ASSIGNMENT_MEDIA_INVALID: 400,
  ASSIGNMENT_MEDIA_LIMIT: 400,
  ASSIGNMENT_MEDIA_NOT_READY: 409,
  ASSIGNMENT_MEDIA_FORBIDDEN: 403,
  ASSIGNMENT_UPLOAD_SESSION_INVALID: 400,
  ASSIGNMENT_UPLOAD_SESSION_EXPIRED: 409,
  ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH: 409,
  ASSIGNMENT_UPLOAD_SESSION_CREATE_FAILED: 500,
  ASSIGNMENT_SCHEDULE_INVALID: 400,
  ASSIGNMENT_PUBLISH_BLOCKED: 409,
  ASSIGNMENT_NOT_PUBLISHED: 409,
  ASSIGNMENT_VERSION_NOT_FOUND: 404,
  ASSIGNMENT_VERSION_CHANGED: 409,
  ASSIGNMENT_NOT_AVAILABLE: 409,
  SUBMISSION_ATTEMPT_LIMIT: 409,
  LESSON_ASSIGNMENT_INVALID: 400,
  REVIEW_NOT_FOUND: 404,
  REVIEW_ALREADY_INVALIDATED: 409,
  REVIEW_INVALIDATION_INVALID: 400,
  SUBMISSION_NOT_FOUND: 404,
  COURSE_NOT_PUBLISHED: 409,
  COURSE_VERSION_CHANGED: 409,
  COURSE_SNAPSHOT_INVALID: 500,
  COURSE_PUBLISHED_IMMUTABLE: 409,
  FREE_COURSE_REVIEW_FORBIDDEN: 409,
  SUBMISSION_STATE_CONFLICT: 409,
  SUBMISSION_CREATE_FAILED: 500,
  SUBMISSION_REVIEW_CREATE_FAILED: 500,
  INTERNAL_ERROR: 500,
  SITE_CONTENT_SCHEMA_INVALID: 400,
  // 站点内容 schema 版本高于当前部署支持范围：数据存在但本部署无法解析，
  // 属服务端能力缺口（升级部署后恢复），客户端无法自行解决 → 503。
  SITE_CONTENT_SCHEMA_TOO_NEW: 503,
  PUBLIC_ASSET_INVALID: 400,
  PORTFOLIO_INVALID: 400,
  TEAM_MEMBER_INVALID: 400,
  BRAND_INVALID: 400,
  SOCIAL_ACCOUNT_INVALID: 400,
  INQUIRY_INVALID: 400,
  INQUIRY_CHALLENGE_INVALID: 400,
  INQUIRY_CHALLENGE_UNAVAILABLE: 503,
  INQUIRY_RATE_LIMITED: 429,
  MEDIA_KIND_INVALID: 400,
  MEDIA_TITLE_INVALID: 400,
  MEDIA_MIME_MISMATCH: 400,
  MEDIA_MIME_UNKNOWN: 400,
  MEDIA_VIDEO_STREAM_MISSING: 400,
  MEDIA_FFPROBE_UNAVAILABLE: 503,
  MEDIA_DURATION_INVALID: 400,
  MEDIA_CONTAINER_INVALID: 400,
  MEDIA_SIZE_INVALID: 400,
  MEDIA_SIZE_LIMIT: 413,
  MEDIA_MALWARE_DETECTED: 422,
  MEDIA_UPLOAD_BUSY: 429,
  ATTACHMENT_RATE_LIMITED: 429,
  IMAGE_RATE_LIMITED: 429,
  MEDIA_SCAN_UNAVAILABLE: 503,
  MEDIA_TEMP_STORAGE_UNAVAILABLE: 503,
  MEDIA_STORAGE_UNAVAILABLE: 503,
  MEDIA_STORAGE_CLEANUP_FAILED: 503,
  COS_STS_UNAVAILABLE: 503,
  COS_UPLOAD_FORBIDDEN: 403,
  IDEMPOTENCY_CONFLICT: 409,
  MEDIA_UPLOAD_IN_PROGRESS: 409,
  MEDIA_NOT_READY: 409,
  MEDIA_ASSET_BUSY: 409,
  MEDIA_JOB_STATE_CONFLICT: 409,
  ATTACHMENT_PENDING_LIMIT: 409,
  IMAGE_STORAGE_LIMIT: 409,
  MEDIA_UPLOAD_REQUEST_INVALID: 400,
  MEDIA_UPLOAD_REQUEST_STATE_CONFLICT: 409,
  MEDIA_UPLOAD_SESSION_INVALID: 400,
  MEDIA_UPLOAD_SESSION_EXPIRED: 409,
  MEDIA_UPLOAD_CONFIRM_MISMATCH: 409,
  MEDIA_UPLOAD_SESSION_CREATE_FAILED: 500,
  MEDIA_CREATE_FAILED: 500,
  MEDIA_JOB_CREATE_FAILED: 500,
  MEDIA_INFECTED: 422,
  MEDIA_DISK_SPACE_UNAVAILABLE: 503,
  LEGACY_UPLOAD_DISABLED: 410,
};

const ERROR_MESSAGE: Record<string, string> = {
  BAD_REQUEST: '请求无效',
  VALIDATION_ERROR: '参数校验失败',
  UNAUTHORIZED: '请先登录',
  FORBIDDEN: '无权执行此操作',
  NOT_FOUND: '资源不存在',
  METHOD_NOT_ALLOWED: '请求方法不被允许',
  UNPROCESSABLE_ENTITY: '请求无法处理',
  VERSION_CONFLICT: '数据已被其他操作修改，请刷新后重试',
  RESOURCE_IN_USE: '资源仍被业务对象引用',
  LAST_ADMIN_REQUIRED: '系统必须保留至少一名有效管理员',
  SYSTEM_ROLE_IMMUTABLE: '系统角色不可修改',
  SYSTEM_ROLE_NAME_IMMUTABLE: '系统角色内部名称不可修改',
  INVALID_PASSWORD: '当前密码错误',
  CSRF_ORIGIN_MISMATCH: '请求来源校验失败',
  ROLE_NOT_FOUND: '角色不存在',
  PERMISSION_NOT_FOUND: '权限不存在',
  PASSWORD_REQUIRED: '当前密码不能为空',
  PROFILE_NAME_INVALID: '个人资料名称无效',
  USER_NOT_FOUND: '用户不存在',
  USER_STATUS_INVALID: '用户状态参数无效',
  SELF_DEACTIVATION_FORBIDDEN: '不能禁用当前登录用户',
  EMAIL_CHANGE_INVALID: '邮箱变更请求无效',
  EMAIL_CHANGE_RATE_LIMITED: '邮箱变更请求过于频繁，请稍后重试',
  EMAIL_DELIVERY_UNAVAILABLE: '验证邮件服务暂不可用',
  EMAIL_CHANGE_LINK_INVALID: '邮箱变更链接无效或已使用',
  RESERVED_ROLE_NAME: '角色名称已被系统保留',
  PERMISSION_NOT_REGISTERED: '权限码未在代码注册表中定义',
  INVALID_SYSTEM_ROLE: '系统角色名称无效',
  RATE_LIMITED: '请求过于频繁，请稍后重试',
  SUBMISSION_CONTENT_REQUIRED: '提交内容不能为空',
  SUBMISSION_CONTENT_TOO_LONG: '提交内容超过长度限制',
  SUBMISSION_REVIEW_INVALID: '批改参数无效',
  SUBMISSION_ATTACHMENT_INVALID: '提交附件无效',
  PROGRESS_INVALID: '学习进度参数无效',
  COURSE_ACCESS_GRANT_INVALID: '课程访问资格参数无效',
  ACCESS_GRANT_STATE_CONFLICT: '课程访问资格状态已变化',
  COURSE_ORDER_INVALID: '课程订单参数无效',
  COURSE_ORDER_EXTERNAL_TRADE_CONFLICT: '外部交易号已被使用',
  COURSE_ORDER_STATE_CONFLICT: '课程订单状态已变化',
  AUDIT_INVALID: '审计筛选参数无效',
  ALERT_INVALID: '告警参数无效',
  ALERT_STATE_CONFLICT: '告警状态已变化',
  EXPORT_INVALID: '导出参数无效',
  COURSE_ACCESS_POLICY_INVALID: '课程访问策略无效',
  COURSE_ACCESS_REQUIRED: '受限课程需要有效课程访问资格',
  LESSON_LOCKED: '章节尚未解锁',
  SUBMISSION_ATTACHMENT_NOT_OWNED: '提交附件无权使用',
  ASSIGNMENT_NOT_FOUND: '作业不存在',
  ASSIGNMENT_IN_USE: '作业已绑定到其他有效小节',
  ASSIGNMENT_COURSE_CONFLICT: '作业存在多个课程归属，无法安全授权',
  ASSIGNMENT_CONTENT_INVALID: '作业正文不符合富文本格式要求',
  ASSIGNMENT_MEDIA_INVALID: '作业媒体引用无效',
  ASSIGNMENT_MEDIA_LIMIT: '作业媒体超出数量或大小限制',
  ASSIGNMENT_MEDIA_NOT_READY: '存在未就绪的媒体，无法保存或发布',
  ASSIGNMENT_MEDIA_FORBIDDEN: '无权使用该媒体资产',
  ASSIGNMENT_UPLOAD_SESSION_INVALID: '上传会话无效',
  ASSIGNMENT_UPLOAD_SESSION_EXPIRED: '上传会话已失效，请重新发起上传',
  ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH: '上传确认与声明不一致',
  ASSIGNMENT_UPLOAD_SESSION_CREATE_FAILED: '上传会话创建失败',
  ASSIGNMENT_SCHEDULE_INVALID: '作业时间或次数设置无效',
  ASSIGNMENT_PUBLISH_BLOCKED: '作业不满足发布条件',
  ASSIGNMENT_NOT_PUBLISHED: '课程包含尚未发布版本的作业',
  ASSIGNMENT_VERSION_NOT_FOUND: '作业版本不存在',
  ASSIGNMENT_VERSION_CHANGED: '作业版本已更新，请刷新后重新提交',
  ASSIGNMENT_NOT_AVAILABLE: '作业当前不可提交',
  SUBMISSION_ATTEMPT_LIMIT: '已达到该作业的最大提交次数',
  LESSON_ASSIGNMENT_INVALID: '小节作业绑定无效',
  REVIEW_NOT_FOUND: '批改记录不存在',
  REVIEW_ALREADY_INVALIDATED: '批改记录已撤回',
  REVIEW_INVALIDATION_INVALID: '批改撤回原因无效',
  SUBMISSION_NOT_FOUND: '提交不存在',
  COURSE_NOT_PUBLISHED: '课程尚未发布',
  COURSE_VERSION_CHANGED: '课程发布版本已变化，请刷新后重试',
  COURSE_SNAPSHOT_INVALID: '课程发布快照损坏',
  COURSE_PUBLISHED_IMMUTABLE: '已发布课程必须先下架才能修改',
  FREE_COURSE_REVIEW_FORBIDDEN: '免费课程 V1 不允许人工批改',
  SUBMISSION_STATE_CONFLICT: '提交状态已变化，请重新读取后重试',
  SUBMISSION_CREATE_FAILED: '提交创建失败',
  SUBMISSION_REVIEW_CREATE_FAILED: '批改创建失败',
  INTERNAL_ERROR: '服务器内部错误',
  SITE_CONTENT_SCHEMA_INVALID: '站点内容字段无效',
  SITE_CONTENT_SCHEMA_TOO_NEW: '站点内容数据版本暂不支持，请稍后重试',
  PUBLIC_ASSET_INVALID: '公开资源无效',
  PORTFOLIO_INVALID: '案例字段无效',
  TEAM_MEMBER_INVALID: '团队成员字段无效',
  BRAND_INVALID: '品牌字段无效',
  SOCIAL_ACCOUNT_INVALID: '社交账号字段无效',
  INQUIRY_INVALID: '留言字段无效',
  INQUIRY_CHALLENGE_INVALID: '安全验证无效',
  INQUIRY_CHALLENGE_UNAVAILABLE: '安全验证服务暂不可用',
  INQUIRY_RATE_LIMITED: '留言提交过于频繁，请稍后重试',
  MEDIA_KIND_INVALID: '媒体上传类型或字段无效',
  MEDIA_TITLE_INVALID: '媒体标题无效',
  MEDIA_MIME_MISMATCH: '文件 MIME 与上传类型不匹配',
  MEDIA_MIME_UNKNOWN: '无法识别或不支持的文件 MIME 类型',
  MEDIA_VIDEO_STREAM_MISSING: '文件不包含有效视频流',
  MEDIA_FFPROBE_UNAVAILABLE: '视频检测服务暂不可用，请稍后重试',
  MEDIA_DURATION_INVALID: '视频时长无效',
  MEDIA_CONTAINER_INVALID: '视频容器无效',
  MEDIA_SIZE_INVALID: '媒体文件大小无效',
  MEDIA_SIZE_LIMIT: '媒体文件超过大小限制',
  MEDIA_MALWARE_DETECTED: '文件未通过安全扫描',
  MEDIA_UPLOAD_BUSY: '媒体上传并发已满，请稍后重试',
  ATTACHMENT_RATE_LIMITED: '附件上传频率超出限制',
  IMAGE_RATE_LIMITED: '图片上传频率超出限制',
  MEDIA_SCAN_UNAVAILABLE: '安全扫描服务暂不可用',
  MEDIA_TEMP_STORAGE_UNAVAILABLE: '媒体临时存储暂不可用',
  MEDIA_STORAGE_UNAVAILABLE: '媒体存储暂不可用',
  MEDIA_STORAGE_CLEANUP_FAILED: '媒体对象清理失败，请重试删除',
  COS_STS_UNAVAILABLE: 'COS 直传暂不可用，请检查配置',
  COS_UPLOAD_FORBIDDEN: 'COS 对象访问被拒绝',
  IDEMPOTENCY_CONFLICT: '幂等键已用于其他请求',
  MEDIA_UPLOAD_IN_PROGRESS: '相同上传请求仍在处理中',
  MEDIA_NOT_READY: '媒体尚未准备完成',
  MEDIA_ASSET_BUSY: '媒体资产正在处理中',
  MEDIA_JOB_STATE_CONFLICT: '媒体任务状态已变化',
  ATTACHMENT_PENDING_LIMIT: '未绑定附件已达到数量或容量上限',
  IMAGE_STORAGE_LIMIT: '用户图片已达到数量或容量上限',
  MEDIA_UPLOAD_REQUEST_INVALID: '媒体上传请求无效',
  MEDIA_UPLOAD_REQUEST_STATE_CONFLICT: '媒体上传请求状态已变化',
  MEDIA_UPLOAD_SESSION_INVALID: '上传会话无效',
  MEDIA_UPLOAD_SESSION_EXPIRED: '上传会话已失效，请重新发起上传',
  MEDIA_UPLOAD_CONFIRM_MISMATCH: '上传确认与 COS 对象不一致',
  MEDIA_UPLOAD_SESSION_CREATE_FAILED: '上传会话创建失败',
  MEDIA_CREATE_FAILED: '媒体资产创建失败',
  MEDIA_JOB_CREATE_FAILED: '媒体任务创建失败',
  MEDIA_INFECTED: '文件未通过安全扫描',
  MEDIA_DISK_SPACE_UNAVAILABLE: '媒体临时存储暂不可用',
  LEGACY_UPLOAD_DISABLED: '旧图片上传接口已停用',
};

const ERROR_ALIASES: Record<string, string> = {
  unauthorized: 'UNAUTHORIZED',
  forbidden: 'FORBIDDEN',
  'not found': 'NOT_FOUND',
  'version conflict': 'VERSION_CONFLICT',
  'validation error': 'VALIDATION_ERROR',
  'unprocessable entity': 'UNPROCESSABLE_ENTITY',
  'resource in use': 'RESOURCE_IN_USE',
  'rate limited': 'RATE_LIMITED',
  'internal error': 'INTERNAL_ERROR',
};

function normalizeErrorCode(value: string) {
  const trimmed = value.trim();
  return (
    ERROR_ALIASES[trimmed.toLowerCase()] ||
    trimmed.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase() ||
    'INTERNAL_ERROR'
  );
}

export function respData<T>(data: T, init?: ResponseInit) {
  return respJson(0, 'ok', data ?? {}, init);
}

// Public published content changes through the admin UI, so keep shared
// caches short while allowing stale-while-revalidate to hide database latency.
export const PUBLIC_CONTENT_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=30, stale-while-revalidate=120',
} as const;

export function respOk(init?: ResponseInit) {
  return respJson(0, 'ok', {}, init);
}

export function respErr(
  codeOrMessage: string,
  messageOrInit?: string | ResponseInit,
  init?: ResponseInit
) {
  const message = typeof messageOrInit === 'string' ? messageOrInit : undefined;
  const responseInit = typeof messageOrInit === 'object' ? messageOrInit : init;
  const code = normalizeErrorCode(codeOrMessage);
  const status = responseInit?.status ?? ERROR_STATUS[code] ?? 400;

  return respJson(code, message || ERROR_MESSAGE[code] || codeOrMessage, null, {
    ...responseInit,
    status,
  });
}

export function respErrorFromUnknown(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const candidate =
    typeof typed?.code === 'string' ? normalizeErrorCode(typed.code) : '';
  if (candidate && ERROR_STATUS[candidate]) {
    const message =
      typeof typed?.message === 'string' ? typed.message : undefined;
    return respErr(candidate, message);
  }
  return respErr('INTERNAL_ERROR');
}

export function respPage(
  items: unknown[],
  total: number,
  page: number | ResponseInit = 1,
  pageSize = 20,
  init?: ResponseInit
) {
  const responseInit = typeof page === 'object' ? page : init;
  const pageNumber = typeof page === 'object' ? 1 : page;
  const normalizedPage = normalizePositiveInteger(pageNumber, 1);
  const normalizedPageSize = Math.min(
    100,
    normalizePositiveInteger(pageSize, 20)
  );

  return respJson(
    0,
    'ok',
    {
      items,
      total,
      page: normalizedPage,
      pageSize: normalizedPageSize,
    },
    responseInit
  );
}

function normalizePositiveInteger(value: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.trunc(value));
}

export function parsePageParams(searchParams: URLSearchParams) {
  const rawPage = Number(searchParams.get('page') || 1);
  const rawPageSize = Number(searchParams.get('pageSize') || 20);
  const page = normalizePositiveInteger(rawPage, 1);
  const pageSize = Math.min(
    100,
    rawPageSize > 0 ? normalizePositiveInteger(rawPageSize, 20) : 20
  );

  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
  };
}

export function respJson(
  code: number | string,
  message: string,
  data?: unknown,
  init?: ResponseInit
) {
  const json: Record<string, unknown> = { code, message };
  if (data !== undefined) json.data = data;
  return Response.json(json, init);
}
