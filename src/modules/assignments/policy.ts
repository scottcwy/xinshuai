export const ASSIGNMENT_DOC_SCHEMA_VERSION = 1;
export const ASSIGNMENT_DOC_MAX_LENGTH = 100_000;
export const ASSIGNMENT_DOC_MAX_DEPTH = 20;
export const ASSIGNMENT_NAME_MAX_LENGTH = 200;
export const ASSIGNMENT_ATTACHMENT_TITLE_MAX_LENGTH = 200;
export const REVIEW_INVALIDATION_REASON_MAX_LENGTH = 2_000;

// Frozen spec §6/§10: media limits per Assignment Version or Submission.
// Videos are direct COS uploads; images/PDF/attachments go through Node.
export const ASSIGNMENT_VIDEO_MAX_COUNT = 5;
export const ASSIGNMENT_VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const ASSIGNMENT_VIDEO_TOTAL_BYTES = 500 * 1024 * 1024;
export const ASSIGNMENT_NON_VIDEO_MAX_COUNT = 5;
export const ASSIGNMENT_NON_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const ASSIGNMENT_NON_VIDEO_TOTAL_BYTES = 50 * 1024 * 1024;

export const ASSIGNMENT_VIDEO_ALLOWED_MIMES = [
  'video/mp4',
  'video/webm',
] as const;
export const ASSIGNMENT_NON_VIDEO_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // xlsx
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', // pptx
  'text/plain', // txt
  'text/csv', // csv
] as const;

type AssignmentPolicyError = Error & { code: string };

function policyError(code: string, message: string): AssignmentPolicyError {
  const error = new Error(message) as AssignmentPolicyError;
  error.code = code;
  return error;
}

// Frozen spec §5/§6: restricted Tiptap document with tables and inline asset
// nodes. Media nodes keep only stable assetId + display attributes; MIME,
// size, owner and object key live in media_asset.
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
  'table',
  'tableRow',
  'tableHeader',
  'tableCell',
  'assetImage',
  'assetVideo',
  'assetFile',
]);
const CONTENT_MARK_TYPES = new Set([
  'bold',
  'italic',
  'strike',
  'code',
  'link',
]);
// Review feedback keeps the restricted text toolbar and never opens media.
const FEEDBACK_MARK_TYPES = new Set(['bold', 'italic', 'code', 'link']);

type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: DocNode[];
  text?: string;
};

export type AssetNodeType = 'assetImage' | 'assetVideo' | 'assetFile';

export type MediaAssetReference = {
  assetId: string;
  nodeType: AssetNodeType;
};

const BLOCK_NODES = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'blockquote',
  'codeBlock',
  'table',
  'assetImage',
  'assetVideo',
  'assetFile',
]);

const ALLOWED_CHILDREN: Record<string, ReadonlySet<string>> = {
  doc: BLOCK_NODES,
  paragraph: new Set(['text', 'hardBreak']),
  heading: new Set(['text', 'hardBreak']),
  blockquote: new Set(['text', 'hardBreak']),
  bulletList: new Set(['listItem']),
  orderedList: new Set(['listItem']),
  listItem: new Set([
    'paragraph',
    'bulletList',
    'orderedList',
    'blockquote',
    'codeBlock',
    'assetImage',
    'assetVideo',
    'assetFile',
  ]),
  table: new Set(['tableRow']),
  tableRow: new Set(['tableHeader', 'tableCell']),
  tableHeader: new Set([
    'paragraph',
    'heading',
    'bulletList',
    'orderedList',
    'blockquote',
    'codeBlock',
    'assetImage',
    'assetVideo',
    'assetFile',
  ]),
  tableCell: new Set([
    'paragraph',
    'heading',
    'bulletList',
    'orderedList',
    'blockquote',
    'codeBlock',
    'assetImage',
    'assetVideo',
    'assetFile',
  ]),
  text: new Set(),
  hardBreak: new Set(),
  assetImage: new Set(),
  assetVideo: new Set(),
  assetFile: new Set(),
};

const TABLE_CELL_ALIGNMENTS = new Set(['left', 'center', 'right']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function assertStringAttr(
  attrs: Record<string, unknown>,
  key: string,
  maxLength: number,
  required: boolean,
  fail: (message: string) => never
) {
  const value = attrs[key];
  if (value === undefined || value === null) {
    if (required) fail(`节点属性 ${key} 不能为空`);
    return null;
  }
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > maxLength ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    fail(`节点属性 ${key} 无效`);
  }
  return value.trim();
}

function assertOptionalAlign(
  attrs: Record<string, unknown>,
  key: string,
  fail: (message: string) => never
) {
  const value = attrs[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !TABLE_CELL_ALIGNMENTS.has(value)) {
    fail(`节点属性 ${key} 无效`);
  }
  return value;
}

function assertOptionalPositiveInt(
  attrs: Record<string, unknown>,
  key: string,
  max: number,
  fail: (message: string) => never
) {
  const value = attrs[key];
  if (value === undefined || value === null) return null;
  if (
    !Number.isInteger(value) ||
    (value as number) < 1 ||
    (value as number) > max
  ) {
    fail(`节点属性 ${key} 无效`);
  }
  return value as number;
}

function assertColwidth(
  attrs: Record<string, unknown>,
  fail: (message: string) => never
) {
  const value = attrs.colwidth;
  if (value === undefined || value === null) return;
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > 20 ||
    !value.every(
      (item) =>
        item === null || (Number.isInteger(item) && (item as number) >= 1)
    )
  ) {
    fail('表格单元格 colwidth 属性无效');
  }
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
  if (node.type === 'tableHeader' || node.type === 'tableCell') {
    if (
      keys.some(
        (key) => !['colspan', 'rowspan', 'colwidth', 'align'].includes(key)
      )
    ) {
      fail('表格单元格属性无效');
    }
    assertOptionalPositiveInt(node.attrs, 'colspan', 20, fail);
    assertOptionalPositiveInt(node.attrs, 'rowspan', 20, fail);
    assertColwidth(node.attrs, fail);
    assertOptionalAlign(node.attrs, 'align', fail);
    return;
  }
  if (node.type === 'assetImage') {
    if (
      keys.some(
        (key) => !['assetId', 'alt', 'caption', 'align', 'width'].includes(key)
      )
    ) {
      fail('图片节点属性无效');
    }
    assertStringAttr(node.attrs, 'assetId', 200, true, fail);
    assertStringAttr(node.attrs, 'alt', 200, false, fail);
    assertStringAttr(node.attrs, 'caption', 500, false, fail);
    assertOptionalAlign(node.attrs, 'align', fail);
    assertOptionalPositiveInt(node.attrs, 'width', 4096, fail);
    return;
  }
  if (node.type === 'assetVideo') {
    if (keys.some((key) => !['assetId', 'caption'].includes(key))) {
      fail('视频节点属性无效');
    }
    assertStringAttr(node.attrs, 'assetId', 200, true, fail);
    assertStringAttr(node.attrs, 'caption', 500, false, fail);
    return;
  }
  if (node.type === 'assetFile') {
    if (
      keys.some((key) => !['assetId', 'label', 'displayMode'].includes(key))
    ) {
      fail('附件节点属性无效');
    }
    assertStringAttr(node.attrs, 'assetId', 200, true, fail);
    assertStringAttr(node.attrs, 'label', 200, false, fail);
    const displayMode = node.attrs.displayMode;
    if (
      displayMode !== undefined &&
      displayMode !== null &&
      displayMode !== 'pdf' &&
      displayMode !== 'attachment'
    ) {
      fail('附件节点 displayMode 无效');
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
  texts: string[],
  parentType: string | null,
  refs: MediaAssetReference[]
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
  if (parentType && !ALLOWED_CHILDREN[parentType].has(typed.type)) {
    fail(`节点 ${typed.type} 不能出现在 ${parentType} 内部`);
  }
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

  if (
    typed.type === 'assetImage' ||
    typed.type === 'assetVideo' ||
    typed.type === 'assetFile'
  ) {
    if (typed.content !== undefined) fail(`节点 ${typed.type} 不允许子节点`);
    refs.push({
      assetId: String(typed.attrs?.assetId).trim(),
      nodeType: typed.type,
    });
    return;
  }

  if (typed.content === undefined) {
    if (
      typed.type === 'table' ||
      typed.type === 'tableRow' ||
      typed.type === 'tableHeader' ||
      typed.type === 'tableCell'
    ) {
      fail(`节点 ${typed.type} 不能为空`);
    }
    return;
  }
  if (!Array.isArray(typed.content)) fail('content 必须是数组');
  if (typed.content.length === 0 && typed.type !== 'doc') {
    fail(`节点 ${typed.type} 不能为空`);
  }
  for (const child of typed.content) {
    walkDoc(child, depth + 1, markTypes, fail, texts, typed.type, refs);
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
  const refs: MediaAssetReference[] = [];
  walkDoc(doc, 0, markTypes, fail, texts, null, refs);
  if (!texts.join('').trim()) fail('富文本内容不能为空');
  return { doc, refs };
}

export function assertAssignmentContentDoc(input: unknown) {
  return assertDoc(input, CONTENT_MARK_TYPES, 'ASSIGNMENT_CONTENT_INVALID').doc;
}

export function assertFeedbackDoc(input: unknown) {
  return assertDoc(input, FEEDBACK_MARK_TYPES, 'SUBMISSION_REVIEW_INVALID').doc;
}

/** Extracts deduplicated asset references in first-occurrence order. */
export function extractAssetReferences(input: unknown): MediaAssetReference[] {
  if (!isPlainObject(input)) return [];
  const fail = (message: string): never => {
    throw policyError('ASSIGNMENT_CONTENT_INVALID', message);
  };
  const texts: string[] = [];
  const refs: MediaAssetReference[] = [];
  walkDoc(input, 0, CONTENT_MARK_TYPES, fail, texts, null, refs);
  const seen = new Map<string, AssetNodeType>();
  return refs.filter((ref) => {
    const existingType = seen.get(ref.assetId);
    if (existingType && existingType !== ref.nodeType) {
      fail('同一媒体资产不能使用不同节点类型');
    }
    if (existingType) return false;
    seen.set(ref.assetId, ref.nodeType);
    return true;
  });
}

/** Maps an asset node type to the media_asset.kind it may reference. */
export function mediaKindForAssetNode(nodeType: AssetNodeType) {
  if (nodeType === 'assetImage') return 'image';
  if (nodeType === 'assetVideo') return 'video';
  return 'attachment';
}

export function assertMediaRefsMatchAssets(
  refs: MediaAssetReference[],
  assets: Array<{ id: string; kind: string }>
) {
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  for (const ref of refs) {
    const asset = assetsById.get(ref.assetId);
    if (!asset) {
      throw policyError(
        'ASSIGNMENT_MEDIA_INVALID',
        '正文引用的媒体资产不存在或已删除'
      );
    }
    if (asset.kind !== mediaKindForAssetNode(ref.nodeType)) {
      throw policyError(
        'ASSIGNMENT_MEDIA_INVALID',
        '正文媒体节点与媒体资产类型不一致'
      );
    }
  }
}

/**
 * Frozen spec §8/§10: count and size limits for videos vs non-videos inside a
 * single Assignment Version or Submission. Historical content may exceed
 * limits when read only; every new save must satisfy them.
 */
export function assertMediaLimits(
  refs: MediaAssetReference[],
  assets: Array<{ id: string; kind: string; sizeBytes: number | null }>
) {
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const videos: MediaAssetReference[] = [];
  const nonVideos: MediaAssetReference[] = [];
  for (const ref of refs) {
    if (ref.nodeType === 'assetVideo') videos.push(ref);
    else nonVideos.push(ref);
  }
  if (videos.length > ASSIGNMENT_VIDEO_MAX_COUNT) {
    throw policyError(
      'ASSIGNMENT_MEDIA_LIMIT',
      `视频最多 ${ASSIGNMENT_VIDEO_MAX_COUNT} 个`
    );
  }
  if (nonVideos.length > ASSIGNMENT_NON_VIDEO_MAX_COUNT) {
    throw policyError(
      'ASSIGNMENT_MEDIA_LIMIT',
      `图片和附件合计最多 ${ASSIGNMENT_NON_VIDEO_MAX_COUNT} 个`
    );
  }

  let videoTotal = 0;
  for (const ref of videos) {
    const sizeBytes = assetsById.get(ref.assetId)?.sizeBytes;
    if (
      !Number.isSafeInteger(sizeBytes as number) ||
      (sizeBytes as number) < 0
    ) {
      throw policyError('ASSIGNMENT_MEDIA_INVALID', '视频资产大小数据无效');
    }
    if ((sizeBytes as number) > ASSIGNMENT_VIDEO_MAX_BYTES) {
      throw policyError('ASSIGNMENT_MEDIA_LIMIT', '单个视频不得超过 500 MB');
    }
    videoTotal += sizeBytes as number;
  }
  if (videoTotal > ASSIGNMENT_VIDEO_TOTAL_BYTES) {
    throw policyError('ASSIGNMENT_MEDIA_LIMIT', '视频合计不得超过 500 MB');
  }

  let nonVideoTotal = 0;
  for (const ref of nonVideos) {
    const sizeBytes = assetsById.get(ref.assetId)?.sizeBytes;
    if (
      !Number.isSafeInteger(sizeBytes as number) ||
      (sizeBytes as number) < 0
    ) {
      throw policyError('ASSIGNMENT_MEDIA_INVALID', '媒体资产大小数据无效');
    }
    if ((sizeBytes as number) > ASSIGNMENT_NON_VIDEO_MAX_BYTES) {
      throw policyError(
        'ASSIGNMENT_MEDIA_LIMIT',
        '单个图片或附件不得超过 50 MB'
      );
    }
    nonVideoTotal += sizeBytes as number;
  }
  if (nonVideoTotal > ASSIGNMENT_NON_VIDEO_TOTAL_BYTES) {
    throw policyError('ASSIGNMENT_MEDIA_LIMIT', '图片和附件合计不得超过 50 MB');
  }
}

export type MediaReferencePolicyInput = {
  refs: MediaAssetReference[];
  assets: Array<{
    id: string;
    kind: string;
    status: string;
    sizeBytes: number | null;
    ownerUserId: string | null;
    createdBy: string | null;
  }>;
  /** When set, every referenced asset must be owned by this user (learner). */
  learnerOwnerId?: string;
  /** When set, publisher may reference own or library assets. */
  actorId?: string;
  requireReady?: boolean;
};

/** Full server-side media reference validation before save/publish/submit. */
export function assertMediaReferences(input: MediaReferencePolicyInput) {
  assertMediaRefsMatchAssets(input.refs, input.assets);
  assertMediaLimits(input.refs, input.assets);
  const assetsById = new Map(input.assets.map((asset) => [asset.id, asset]));
  for (const ref of input.refs) {
    const asset = assetsById.get(ref.assetId)!;
    if (input.requireReady && asset.status !== 'ready') {
      throw policyError(
        'ASSIGNMENT_MEDIA_NOT_READY',
        '存在未就绪的媒体，无法保存或发布'
      );
    }
    if (input.learnerOwnerId) {
      if (asset.ownerUserId !== input.learnerOwnerId) {
        throw policyError(
          'ASSIGNMENT_MEDIA_FORBIDDEN',
          '不能引用其他用户的媒体资产'
        );
      }
    } else if (input.actorId) {
      const ownedByActor =
        asset.ownerUserId === input.actorId ||
        asset.createdBy === input.actorId;
      const libraryAsset = asset.ownerUserId === null;
      if (!ownedByActor && !libraryAsset) {
        throw policyError(
          'ASSIGNMENT_MEDIA_FORBIDDEN',
          '媒体资产不属于当前用户或媒体库'
        );
      }
    }
  }
}

export function assertMediaAssetMimeAllowed(kind: string, mimeType: string) {
  const normalized = mimeType.split(';', 1)[0].trim().toLowerCase();
  if (kind === 'video') {
    if (!ASSIGNMENT_VIDEO_ALLOWED_MIMES.includes(normalized as never)) {
      throw policyError('ASSIGNMENT_MEDIA_INVALID', '视频仅支持 MP4 和 WebM');
    }
    return;
  }
  if (kind === 'image' || kind === 'attachment') {
    if (!ASSIGNMENT_NON_VIDEO_ALLOWED_MIMES.includes(normalized as never)) {
      throw policyError('ASSIGNMENT_MEDIA_INVALID', '图片和附件仅支持冻结格式');
    }
    return;
  }
  throw policyError('ASSIGNMENT_MEDIA_INVALID', '媒体类型无效');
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
    node.type === 'codeBlock' ||
    node.type === 'tableCell' ||
    node.type === 'tableHeader' ||
    node.type === 'tableRow'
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
    case 'table':
      return `<table><tbody>${children}</tbody></table>`;
    case 'tableRow':
      return `<tr>${children}</tr>`;
    case 'tableHeader':
      return `<th>${children}</th>`;
    case 'tableCell':
      return `<td>${children}</td>`;
    case 'assetImage':
      return `<figure data-asset-type="image" data-asset-id="${escapeHtml(String(node.attrs?.assetId || ''))}"></figure>`;
    case 'assetVideo':
      return `<figure data-asset-type="video" data-asset-id="${escapeHtml(String(node.attrs?.assetId || ''))}"></figure>`;
    case 'assetFile':
      return `<figure data-asset-type="file" data-asset-id="${escapeHtml(String(node.attrs?.assetId || ''))}"></figure>`;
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
 * Normalizes the mutable schedule inputs (spec §3). `undefined` keeps the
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

export function assertInvalidationReason(input: unknown) {
  if (typeof input !== 'string' || !input.trim()) {
    throw policyError('REVIEW_INVALIDATION_INVALID', '撤回原因不能为空');
  }
  if (input.trim().length > REVIEW_INVALIDATION_REASON_MAX_LENGTH) {
    throw policyError('REVIEW_INVALIDATION_INVALID', '撤回原因超过长度限制');
  }
  return input.trim();
}
