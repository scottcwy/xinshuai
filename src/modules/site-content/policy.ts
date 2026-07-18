export const SITE_CONTENT_KEYS = ['site-config', 'home-content'] as const;

export type SiteContentKey = (typeof SITE_CONTENT_KEYS)[number];

type SiteContentError = Error & { code: string };

function siteContentError(code: string, message: string): SiteContentError {
  const error = new Error(message) as SiteContentError;
  error.code = code;
  return error;
}

export function assertSiteContentKey(
  value: string
): asserts value is SiteContentKey {
  if (!SITE_CONTENT_KEYS.includes(value as SiteContentKey)) {
    throw siteContentError('INVALID_CONTENT_KEY', '站点内容 Key 无效');
  }
}

export function parseSiteContentPayload(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw siteContentError(
      'VALIDATION_ERROR',
      '站点内容必须是结构化 JSON 对象'
    );
  }

  try {
    return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  } catch {
    throw siteContentError('VALIDATION_ERROR', '站点内容不是有效 JSON');
  }
}

export function parseStoredSiteContent(value: string) {
  try {
    return parseSiteContentPayload(JSON.parse(value));
  } catch (error) {
    if ((error as { code?: string })?.code === 'VALIDATION_ERROR') throw error;
    throw siteContentError('INTERNAL_ERROR', '站点内容数据损坏');
  }
}
