import { assertAssignmentContentDoc } from '@/modules/assignments/policy';

export const SUBMISSION_CONTENT_MAX_LENGTH = 200_000;
export const SUBMISSION_DOC_SCHEMA_VERSION = 1;
export const REVIEW_FEEDBACK_MAX_LENGTH = 20_000;
export const REVIEW_GRADE_MIN = 0;
export const REVIEW_GRADE_MAX = 100;
export const SUBMISSION_ATTACHMENT_MAX_COUNT = 5;
export const SUBMISSION_ATTACHMENT_MAX_TOTAL_BYTES = 200 * 1024 * 1024;

type SubmissionPolicyError = Error & { code: string };

function policyError(code: string, message: string): SubmissionPolicyError {
  const error = new Error(message) as SubmissionPolicyError;
  error.code = code;
  return error;
}

const ALLOWED_TAGS = new Set([
  'a',
  'blockquote',
  'br',
  'code',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ol',
  'p',
  'pre',
  'strong',
  'u',
  'ul',
]);

function escapeAttribute(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function safeHref(attributes: string) {
  const match = attributes.match(
    /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
  );
  const href = (match?.[1] || match?.[2] || match?.[3] || '').trim();
  return /^https:\/\//i.test(href) ? href : null;
}

/**
 * Small server-side allow-list sanitizer for submission rich text.
 * Attributes are discarded except for https links; event handlers and
 * dangerous element bodies cannot survive the tag allow-list.
 */
export function sanitizeSubmissionHtml(input: string) {
  return input
    .replace(
      /<\s*(script|style|object|embed|svg|iframe)\b[^>]*>[\s\S]*?(?:<\s*\/\s*\1\s*>|$)/gi,
      ''
    )
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*\/?\s*([a-z0-9]+)([^>]*)>/gi, (full, rawName, attributes) => {
      const name = String(rawName).toLowerCase();
      if (!ALLOWED_TAGS.has(name)) return '';
      if (/^<\s*\//.test(full)) return `</${name}>`;
      if (name === 'br') return '<br>';
      if (name === 'a') {
        const href = safeHref(String(attributes));
        return href ? `<a href="${escapeAttribute(href)}">` : '<a>';
      }
      return `<${name}>`;
    });
}

function stripHtml(value: string) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Frozen spec §12: submission body source of truth is a Tiptap JSON doc that
 * shares the assignment whitelist (text, tables, asset nodes). The server
 * re-extracts media references; client attachment lists are never trusted.
 */
export function assertSubmissionContentDoc(input: unknown) {
  const serialized = JSON.stringify(input ?? null);
  if (serialized.length > SUBMISSION_CONTENT_MAX_LENGTH) {
    throw policyError('SUBMISSION_CONTENT_TOO_LONG', '提交内容超过长度限制');
  }
  try {
    return assertAssignmentContentDoc(input);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'ASSIGNMENT_CONTENT_INVALID') {
      const message = (error as Error).message;
      if (message.includes('富文本内容不能为空')) {
        throw policyError('SUBMISSION_CONTENT_REQUIRED', '提交内容不能为空');
      }
      throw policyError('SUBMISSION_CONTENT_INVALID', '提交内容不符合格式要求');
    }
    throw error;
  }
}

type SubmissionDocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: SubmissionDocNode[];
  text?: string;
};

/**
 * Frozen spec §18: historical/legacy HTML submissions are converted into a
 * safe paragraph projection. This is a compatibility fallback only; new
 * submissions must send Tiptap content_doc.
 */
export function htmlToSubmissionDoc(input: string): SubmissionDocNode {
  const sanitized = sanitizeSubmissionHtml(input);
  const lines = sanitized
    .replace(/<\/p>|<\/h[1-6]>|<\/li>|<\/pre>|\n/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((line) => line.replace(/&nbsp;/gi, ' ').trim())
    .filter(Boolean);
  const content = lines.map((line) => ({
    type: 'paragraph' as const,
    content: [{ type: 'text' as const, text: line }],
  }));
  if (content.length === 0) {
    throw policyError('SUBMISSION_CONTENT_REQUIRED', '提交内容不能为空');
  }
  return { type: 'doc', content };
}

export function assertSubmissionDocumentSchemaVersion(input: unknown) {
  if (input === undefined || input === null)
    return SUBMISSION_DOC_SCHEMA_VERSION;
  if (!Number.isInteger(input) || (input as number) < 1) {
    throw policyError('SUBMISSION_CONTENT_INVALID', '文档 schema 版本无效');
  }
  return input as number;
}

export function assertSubmissionContent(input: unknown) {
  if (typeof input !== 'string' || !input.trim()) {
    throw policyError('SUBMISSION_CONTENT_REQUIRED', '提交内容不能为空');
  }
  if (input.length > SUBMISSION_CONTENT_MAX_LENGTH) {
    throw policyError('SUBMISSION_CONTENT_TOO_LONG', '提交内容超过长度限制');
  }

  const sanitized = sanitizeSubmissionHtml(input).trim();
  if (!stripHtml(sanitized)) {
    throw policyError('SUBMISSION_CONTENT_REQUIRED', '提交内容不能为空');
  }
  return sanitized;
}

export function assertReviewAllowedForCourse(accessPolicy: string) {
  if (accessPolicy === 'free') {
    throw policyError(
      'FREE_COURSE_REVIEW_FORBIDDEN',
      '免费课程 V1 不允许人工批改'
    );
  }
  if (accessPolicy !== 'restricted') {
    throw policyError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
  }
}

export function assertLearnerSubmissionReadAccess(
  accessPolicy: string,
  hasActiveAccess: boolean,
  hasHistory: boolean
) {
  if (accessPolicy === 'free' || hasActiveAccess || hasHistory) return;
  if (accessPolicy === 'restricted') {
    throw policyError('COURSE_ACCESS_REQUIRED', '受限课程需要有效课程访问资格');
  }
  throw policyError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
}

export function nextAttemptNumber(attempts: number[]) {
  for (const attempt of attempts) {
    if (!Number.isInteger(attempt) || attempt < 1) {
      throw policyError('SUBMISSION_ATTEMPT_INVALID', '提交次数无效');
    }
  }
  return attempts.length ? Math.max(...attempts) + 1 : 1;
}

export function assertAttachmentAssetIds(input: unknown) {
  if (input === undefined) return [];
  if (
    !Array.isArray(input) ||
    !input.every((assetId) => typeof assetId === 'string' && assetId.trim())
  ) {
    throw policyError('SUBMISSION_ATTACHMENT_INVALID', '附件资产 ID 无效');
  }
  return input.map((assetId) => assetId.trim());
}

export function assertSubmissionAttachmentLimits(
  assetIds: string[],
  assets: Array<{ id: string; sizeBytes: number | null }>
) {
  if (new Set(assetIds).size !== assetIds.length) {
    throw policyError('SUBMISSION_ATTACHMENT_INVALID', '附件 ID 不得重复');
  }
  if (assetIds.length > SUBMISSION_ATTACHMENT_MAX_COUNT) {
    throw policyError(
      'SUBMISSION_ATTACHMENT_INVALID',
      '单次提交最多允许 5 个附件'
    );
  }

  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  let totalBytes = 0;
  for (const assetId of assetIds) {
    const asset = assetsById.get(assetId);
    if (
      !asset ||
      typeof asset.sizeBytes !== 'number' ||
      !Number.isSafeInteger(asset.sizeBytes) ||
      asset.sizeBytes < 0
    ) {
      throw policyError('SUBMISSION_ATTACHMENT_INVALID', '附件大小数据无效');
    }
    totalBytes += asset.sizeBytes;
  }
  if (totalBytes > SUBMISSION_ATTACHMENT_MAX_TOTAL_BYTES) {
    throw policyError(
      'SUBMISSION_ATTACHMENT_INVALID',
      '单次提交附件总大小不得超过 200 MB'
    );
  }
}

export function assertReviewPayload(input: {
  grade?: unknown;
  feedback?: unknown;
}) {
  if (
    !Number.isInteger(input.grade) ||
    (input.grade as number) < REVIEW_GRADE_MIN ||
    (input.grade as number) > REVIEW_GRADE_MAX
  ) {
    throw policyError(
      'SUBMISSION_REVIEW_INVALID',
      '评分必须是 0 到 100 的整数'
    );
  }
  if (typeof input.feedback !== 'string' || !input.feedback.trim()) {
    throw policyError('SUBMISSION_REVIEW_INVALID', '批改反馈不能为空');
  }
  if (input.feedback.length > REVIEW_FEEDBACK_MAX_LENGTH) {
    throw policyError('SUBMISSION_REVIEW_INVALID', '批改反馈超过长度限制');
  }
  return {
    grade: input.grade as number,
    feedback: input.feedback.trim(),
  };
}
