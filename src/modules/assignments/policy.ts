export const ASSIGNMENT_DOC_SCHEMA_VERSION = 1;
export const ASSIGNMENT_DOC_MAX_LENGTH = 100_000;
export const ASSIGNMENT_DOC_MAX_DEPTH = 20;
export const ASSIGNMENT_NAME_MAX_LENGTH = 200;
export const ASSIGNMENT_ATTACHMENT_MAX_COUNT = 20;
export const ASSIGNMENT_ATTACHMENT_TITLE_MAX_LENGTH = 200;
export const REVIEW_INVALIDATION_REASON_MAX_LENGTH = 2_000;

type AssignmentPolicyError = Error & { code: string };

function policyError(code: string, message: string): AssignmentPolicyError {
  const error = new Error(message) as AssignmentPolicyError;
  error.code = code;
  return error;
}

// Frozen spec §4: restricted Tiptap document. Media never lives inside the
// document; images and videos are version attachments referenced by asset id.
const DOC_NODE_TYPES = new Set([
  'doc',
  'paragraph',
  'heading',
  'text',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'hardBreak',
]);
const CONTENT_MARK_TYPES = new Set([
  'bold',
  'italic',
  'strike',
  'code',
  'link',
]);
// Review feedback allows the same structure but no strikethrough (spec §4).
const FEEDBACK_MARK_TYPES = new Set(['bold', 'italic', 'code', 'link']);

type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: DocNode[];
  text?: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function assertNodeAttrs(node: DocNode, fail: (message: string) => never) {
  if (node.attrs === undefined) return;
  if (!isPlainObject(node.attrs)) fail(`节点 ${node.type} 属性无效`);
  const keys = Object.keys(node.attrs);
  if (node.type === 'heading') {
    const level = node.attrs.level;
    if (
      keys.some((key) => key !== 'level') ||
      !Number.isInteger(level) ||
      (level as number) < 1 ||
      (level as number) > 6
    ) {
      fail('标题级别无效');
    }
    return;
  }
  if (node.type === 'codeBlock') {
    if (
      keys.some((key) => key !== 'language') ||
      (node.attrs.language !== null &&
        node.attrs.language !== undefined &&
        typeof node.attrs.language !== 'string')
    ) {
      fail('代码块语言属性无效');
    }
    return;
  }
  if (node.type === 'orderedList') {
    if (
      keys.some((key) => key !== 'start') ||
      (node.attrs.start !== undefined && !Number.isInteger(node.attrs.start))
    ) {
      fail('有序列表起始值无效');
    }
    return;
  }
  if (keys.length > 0) fail(`节点 ${node.type} 不允许携带属性`);
}

function assertMarks(
  node: DocNode,
  markTypes: Set<string>,
  fail: (message: string) => never
) {
  if (node.marks === undefined) return;
  if (node.type !== 'text') fail('仅文本节点允许携带 marks');
  if (!Array.isArray(node.marks)) fail('marks 必须是数组');
  for (const mark of node.marks) {
    if (!isPlainObject(mark) || typeof mark.type !== 'string') {
      fail('mark 结构无效');
    }
    if (!markTypes.has(mark.type)) fail(`不允许的 mark 类型：${mark.type}`);
    if (mark.type === 'link') {
      if (
        !isPlainObject(mark.attrs) ||
        Object.keys(mark.attrs).some((key) => key !== 'href') ||
        typeof mark.attrs.href !== 'string' ||
        !/^https:\/\/\S+$/i.test(mark.attrs.href)
      ) {
        fail('链接必须是 https 协议且只包含 href');
      }
    } else if (mark.attrs !== undefined) {
      fail(`mark ${mark.type} 不允许携带属性`);
    }
  }
}

function walkDoc(
  node: unknown,
  depth: number,
  markTypes: Set<string>,
  fail: (message: string) => never,
  texts: string[]
) {
  if (depth > ASSIGNMENT_DOC_MAX_DEPTH) fail('文档嵌套层级过深');
  if (!isPlainObject(node) || typeof node.type !== 'string') {
    fail('节点结构无效');
  }
  const typed = node as DocNode;
  if (!DOC_NODE_TYPES.has(typed.type)) {
    fail(`不允许的节点类型：${typed.type}`);
  }
  if (typed.type === 'doc' && depth > 0) fail('doc 节点只能是根节点');
  assertNodeAttrs(typed, fail);
  assertMarks(typed, markTypes, fail);

  if (typed.type === 'text') {
    if (typeof typed.text !== 'string' || typed.text.length === 0) {
      fail('文本节点内容无效');
    }
    if (typed.content !== undefined) fail('文本节点不允许子节点');
    texts.push(typed.text);
    return;
  }
  if (typed.text !== undefined) fail(`节点 ${typed.type} 不允许携带 text`);
  if (typed.content === undefined) return;
  if (!Array.isArray(typed.content)) fail('content 必须是数组');
  for (const child of typed.content) {
    walkDoc(child, depth + 1, markTypes, fail, texts);
  }
}

function assertDoc(input: unknown, markTypes: Set<string>, errorCode: string) {
  const fail = (message: string): never => {
    throw policyError(errorCode, message);
  };
  if (!isPlainObject(input)) fail('富文本文档必须是 JSON 对象');
  const serialized = JSON.stringify(input);
  if (serialized.length > ASSIGNMENT_DOC_MAX_LENGTH) {
    fail('富文本文档超过大小限制');
  }
  const doc = input as DocNode;
  if (doc.type !== 'doc' || !Array.isArray(doc.content)) {
    fail('根节点必须是包含 content 的 doc');
  }
  const texts: string[] = [];
  walkDoc(doc, 0, markTypes, fail, texts);
  if (!texts.join('').trim()) fail('富文本内容不能为空');
  return doc;
}

export function assertAssignmentContentDoc(input: unknown) {
  return assertDoc(input, CONTENT_MARK_TYPES, 'ASSIGNMENT_CONTENT_INVALID');
}

export function assertFeedbackDoc(input: unknown) {
  return assertDoc(input, FEEDBACK_MARK_TYPES, 'SUBMISSION_REVIEW_INVALID');
}

function collectText(node: DocNode, parts: string[]) {
  if (node.type === 'text') {
    parts.push(node.text || '');
    return;
  }
  for (const child of node.content || []) collectText(child, parts);
  if (
    node.type === 'paragraph' ||
    node.type === 'heading' ||
    node.type === 'listItem' ||
    node.type === 'blockquote' ||
    node.type === 'codeBlock'
  ) {
    parts.push('\n');
  }
}

/** Plain-text projection used for legacy mirror columns and search. */
export function serializeDocToText(doc: DocNode) {
  const parts: string[] = [];
  collectText(doc, parts);
  return parts
    .join('')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function markupText(node: DocNode) {
  let html = escapeHtml(node.text || '');
  for (const mark of node.marks || []) {
    if (mark.type === 'bold') html = `<strong>${html}</strong>`;
    else if (mark.type === 'italic') html = `<em>${html}</em>`;
    else if (mark.type === 'strike') html = `<s>${html}</s>`;
    else if (mark.type === 'code') html = `<code>${html}</code>`;
    else if (mark.type === 'link') {
      const href = escapeHtml(String(mark.attrs?.href || ''));
      html = `<a href="${href}">${html}</a>`;
    }
  }
  return html;
}

function nodeToHtml(node: DocNode): string {
  const children = (node.content || []).map(nodeToHtml).join('');
  switch (node.type) {
    case 'doc':
      return children;
    case 'paragraph':
      return `<p>${children}</p>`;
    case 'heading':
      return `<h${node.attrs?.level}>${children}</h${node.attrs?.level}>`;
    case 'bulletList':
      return `<ul>${children}</ul>`;
    case 'orderedList':
      return `<ol>${children}</ol>`;
    case 'listItem':
      return `<li>${children}</li>`;
    case 'blockquote':
      return `<blockquote>${children}</blockquote>`;
    case 'codeBlock':
      return `<pre><code>${children}</code></pre>`;
    case 'hardBreak':
      return '<br>';
    case 'text':
      return markupText(node);
    default:
      return children;
  }
}

/** HTML projection used only for the legacy mirror columns on publish. */
export function serializeDocToHtml(doc: DocNode) {
  return nodeToHtml(doc);
}

export function assertAssignmentName(input: unknown) {
  if (typeof input !== 'string' || !input.trim()) {
    throw policyError('VALIDATION_ERROR', '作业名称不能为空');
  }
  if (input.trim().length > ASSIGNMENT_NAME_MAX_LENGTH) {
    throw policyError('VALIDATION_ERROR', '作业名称超过长度限制');
  }
  return input.trim();
}

function normalizeDateInput(value: unknown, label: string) {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (typeof value !== 'string' && !(value instanceof Date)) {
    throw policyError('ASSIGNMENT_SCHEDULE_INVALID', `${label}格式无效`);
  }
  if (Number.isNaN(date.getTime())) {
    throw policyError('ASSIGNMENT_SCHEDULE_INVALID', `${label}格式无效`);
  }
  return date;
}

/**
 * Normalizes the mutable schedule inputs (spec §6). `undefined` keeps the
 * current value, `null` clears it.
 */
export function normalizeScheduleInput(input: {
  availableFrom?: unknown;
  dueAt?: unknown;
  maxAttempts?: unknown;
}) {
  const result: {
    availableFrom?: Date | null;
    dueAt?: Date | null;
    maxAttempts?: number | null;
  } = {};
  if (input.availableFrom !== undefined) {
    result.availableFrom = normalizeDateInput(input.availableFrom, '开放时间');
  }
  if (input.dueAt !== undefined) {
    result.dueAt = normalizeDateInput(input.dueAt, '截止时间');
  }
  if (input.maxAttempts !== undefined) {
    if (input.maxAttempts === null) {
      result.maxAttempts = null;
    } else if (
      !Number.isInteger(input.maxAttempts) ||
      (input.maxAttempts as number) < 1
    ) {
      throw policyError(
        'ASSIGNMENT_SCHEDULE_INVALID',
        '最大提交次数必须是不小于 1 的整数'
      );
    } else {
      result.maxAttempts = input.maxAttempts as number;
    }
  }
  return result;
}

export function assertScheduleWindow(
  availableFrom: Date | null,
  dueAt: Date | null
) {
  if (availableFrom && dueAt && dueAt.getTime() <= availableFrom.getTime()) {
    throw policyError(
      'ASSIGNMENT_SCHEDULE_INVALID',
      '截止时间必须晚于开放时间'
    );
  }
}

export type VersionAttachmentInput = {
  assetId: string;
  type: 'image' | 'video';
  title: string | null;
};

/** Attachments are asset references only; never URLs or inline payloads. */
export function assertVersionAttachmentsPayload(input: unknown) {
  if (input === undefined) return [] as VersionAttachmentInput[];
  if (!Array.isArray(input)) {
    throw policyError('ASSIGNMENT_ATTACHMENT_INVALID', '附件必须是数组');
  }
  if (input.length > ASSIGNMENT_ATTACHMENT_MAX_COUNT) {
    throw policyError('ASSIGNMENT_ATTACHMENT_INVALID', '附件数量超过限制');
  }
  const items: VersionAttachmentInput[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (!isPlainObject(item)) {
      throw policyError('ASSIGNMENT_ATTACHMENT_INVALID', '附件结构无效');
    }
    const assetId = typeof item.assetId === 'string' ? item.assetId.trim() : '';
    if (!assetId) {
      throw policyError('ASSIGNMENT_ATTACHMENT_INVALID', '附件资产 ID 无效');
    }
    if (seen.has(assetId)) {
      throw policyError('ASSIGNMENT_ATTACHMENT_INVALID', '附件资产不得重复');
    }
    seen.add(assetId);
    if (item.type !== 'image' && item.type !== 'video') {
      throw policyError(
        'ASSIGNMENT_ATTACHMENT_INVALID',
        '附件类型必须是 image 或 video'
      );
    }
    let title: string | null = null;
    if (item.title !== undefined && item.title !== null) {
      if (
        typeof item.title !== 'string' ||
        item.title.trim().length > ASSIGNMENT_ATTACHMENT_TITLE_MAX_LENGTH
      ) {
        throw policyError('ASSIGNMENT_ATTACHMENT_INVALID', '附件标题无效');
      }
      title = item.title.trim() || null;
    }
    items.push({ assetId, type: item.type, title });
  }
  return items;
}

/** Draft-time check: assets must exist, match kind, and not be deleted. */
export function assertAttachmentAssetsUsable(
  attachments: VersionAttachmentInput[],
  assets: Array<{ id: string; kind: string }>
) {
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  for (const attachment of attachments) {
    const asset = assetsById.get(attachment.assetId);
    if (!asset) {
      throw policyError(
        'ASSIGNMENT_ATTACHMENT_INVALID',
        '附件资产不存在或已删除'
      );
    }
    if (asset.kind !== attachment.type) {
      throw policyError(
        'ASSIGNMENT_ATTACHMENT_INVALID',
        '附件类型与媒体资产类型不一致'
      );
    }
  }
}

/** Publish-time check (spec §4): every attachment asset must be ready. */
export function assertAttachmentsReadyForPublish(
  assets: Array<{ id: string; status: string }>
) {
  for (const asset of assets) {
    if (asset.status !== 'ready') {
      throw policyError(
        'ASSIGNMENT_PUBLISH_BLOCKED',
        '存在未就绪的附件，无法发布'
      );
    }
  }
}

export function assertInvalidationReason(input: unknown) {
  if (typeof input !== 'string' || !input.trim()) {
    throw policyError('REVIEW_INVALIDATION_INVALID', '撤回原因不能为空');
  }
  if (input.trim().length > REVIEW_INVALIDATION_REASON_MAX_LENGTH) {
    throw policyError('REVIEW_INVALIDATION_INVALID', '撤回原因超过长度限制');
  }
  return input.trim();
}
