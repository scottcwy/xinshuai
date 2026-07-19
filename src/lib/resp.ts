const ERROR_STATUS: Record<string, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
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
  SUBMISSION_ATTACHMENT_NOT_OWNED: 403,
  ASSIGNMENT_NOT_FOUND: 404,
  SUBMISSION_NOT_FOUND: 404,
  COURSE_NOT_PUBLISHED: 409,
  FREE_COURSE_REVIEW_FORBIDDEN: 409,
  SUBMISSION_STATE_CONFLICT: 409,
  SUBMISSION_CREATE_FAILED: 500,
  SUBMISSION_REVIEW_CREATE_FAILED: 500,
  INTERNAL_ERROR: 500,
  SITE_CONTENT_SCHEMA_INVALID: 400,
  PUBLIC_ASSET_INVALID: 400,
  PORTFOLIO_INVALID: 400,
  TEAM_MEMBER_INVALID: 400,
  BRAND_INVALID: 400,
  SOCIAL_ACCOUNT_INVALID: 400,
  INQUIRY_INVALID: 400,
  INQUIRY_CHALLENGE_INVALID: 400,
  INQUIRY_CHALLENGE_UNAVAILABLE: 503,
  INQUIRY_RATE_LIMITED: 429,
};

const ERROR_MESSAGE: Record<string, string> = {
  BAD_REQUEST: '请求无效',
  VALIDATION_ERROR: '参数校验失败',
  UNAUTHORIZED: '请先登录',
  FORBIDDEN: '无权执行此操作',
  NOT_FOUND: '资源不存在',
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
  SUBMISSION_ATTACHMENT_NOT_OWNED: '提交附件无权使用',
  ASSIGNMENT_NOT_FOUND: '作业不存在',
  SUBMISSION_NOT_FOUND: '提交不存在',
  COURSE_NOT_PUBLISHED: '课程尚未发布',
  FREE_COURSE_REVIEW_FORBIDDEN: '免费课程 V1 不允许人工批改',
  SUBMISSION_STATE_CONFLICT: '提交状态已变化，请重新读取后重试',
  SUBMISSION_CREATE_FAILED: '提交创建失败',
  SUBMISSION_REVIEW_CREATE_FAILED: '批改创建失败',
  INTERNAL_ERROR: '服务器内部错误',
  SITE_CONTENT_SCHEMA_INVALID: '站点内容字段无效',
  PUBLIC_ASSET_INVALID: '公开资源无效',
  PORTFOLIO_INVALID: '案例字段无效',
  TEAM_MEMBER_INVALID: '团队成员字段无效',
  BRAND_INVALID: '品牌字段无效',
  SOCIAL_ACCOUNT_INVALID: '社交账号字段无效',
  INQUIRY_INVALID: '留言字段无效',
  INQUIRY_CHALLENGE_INVALID: '安全验证无效',
  INQUIRY_CHALLENGE_UNAVAILABLE: '安全验证服务暂不可用',
  INQUIRY_RATE_LIMITED: '留言提交过于频繁，请稍后重试',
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
    rawPageSize > 0 && Number.isFinite(rawPageSize)
      ? Math.trunc(rawPageSize)
      : 20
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
