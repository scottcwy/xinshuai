import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('assignment doc schema version bumps to 2 for assetImageRow', async () => {
  const policy = await read('src/modules/assignments/policy.ts');
  assert.match(policy, /ASSIGNMENT_DOC_SCHEMA_VERSION = 2/);
  assert.match(policy, /'assetImageRow'/);
});

test('policy registers assetImageRow as a block container of assetImage only', async () => {
  const policy = await read('src/modules/assignments/policy.ts');
  assert.match(policy, /DOC_NODE_TYPES = new Set\([\s\S]*'assetImageRow'/);
  assert.match(policy, /BLOCK_NODES = new Set\([\s\S]*'assetImageRow'/);
  assert.match(policy, /assetImageRow: new Set\(\['assetImage'\]\)/);
  // 允许位置：doc（经 BLOCK_NODES）、listItem、tableHeader、tableCell；不含 blockquote
  assert.match(policy, /tableCell: new Set\([\s\S]*'assetImageRow'/);
  assert.match(policy, /listItem: new Set\([\s\S]*'assetImageRow'/);
  assert.match(policy, /blockquote: new Set\(\['text', 'hardBreak'\]\)/);
});

test('policy rejects empty, oversized, and non-image rows', async () => {
  const policy = await read('src/modules/assignments/policy.ts');
  assert.match(policy, /图片行不能为空/);
  assert.match(policy, /图片行最多 4 张图片/);
  assert.match(policy, /图片行只允许包含图片节点/);
  assert.match(policy, /node\.type === 'assetImageRow'/);
  assert.match(policy, /assetImageRow: new Set\(\['assetImage'\]\)/);
});

test('policy renders assetImageRow to a row div and separates text projection', async () => {
  const policy = await read('src/modules/assignments/policy.ts');
  assert.match(policy, /data-asset-row="image"/);
  assert.match(policy, /node\.type === 'assetImageRow'/);
  assert.match(
    policy,
    /node\.type === 'assetImageRow'[\s\S]*parts\.push\('\\n'\)/
  );
});

test('learner assignment summary exposes scheduling fields', async () => {
  const service = await read('src/modules/submissions/service.ts');
  const summary = service.slice(
    service.indexOf('function learnerAssignmentSummary'),
    service.indexOf('export async function assertLearnerAssignmentMediaScope')
  );
  assert.match(summary, /availableFrom: context\.availableFrom/);
  assert.match(summary, /dueAt: context\.dueAt/);
  assert.match(summary, /maxAttempts: context\.maxAttempts/);
});

test('learner assignment type carries availableFrom, dueAt, maxAttempts', async () => {
  const types = await read('src/lib/learner-academy.ts');
  assert.match(types, /availableFrom: string \| null/);
  assert.match(types, /dueAt: string \| null/);
  assert.match(types, /maxAttempts: number \| null/);
});

test('submission schema version derives from content when the client omits it', async () => {
  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /contentDocContainsAssetImageRow/);
  assert.match(service, /ASSIGNMENT_DOC_SCHEMA_VERSION/);
  assert.match(service, /SUBMISSION_DOC_SCHEMA_VERSION/);
  const derive = service.slice(
    service.indexOf('const documentSchemaVersion ='),
    service.indexOf('const contentHtml = serializeDocToHtml(contentDoc);')
  );
  assert.match(derive, /input\.documentSchemaVersion === undefined/);
  assert.match(derive, /contentDocContainsAssetImageRow\(contentDoc\)/);
  assert.match(derive, /ASSIGNMENT_DOC_SCHEMA_VERSION/);
  assert.match(derive, /SUBMISSION_DOC_SCHEMA_VERSION/);
});

test('soft delete assignment releases version attachments and audits the count', async () => {
  const service = await read('src/modules/assignments/service.ts');
  const soft = service.slice(
    service.indexOf('export async function softDeleteAssignment'),
    service.indexOf('export async function listLessonAssignmentIds')
  );
  assert.match(
    soft,
    /selectDistinct\(\{ assignmentVersionId: submission\.assignmentVersionId \}\)/
  );
  assert.match(soft, /delete\(assignmentVersionAttachment\)/);
  assert.match(soft, /releaseVersionIds/);
  assert.match(soft, /releasedMediaCount/);
  assert.match(soft, /retainedVersionIds/);
});

// ── 阶段 2：前端删除与提示（assignment-media-lifecycle-fix-v1 §5） ───────────

test('client upload hook exposes schema version and deletes via assignment-scoped DELETE', async () => {
  const media = await read('src/components/editor/media-upload.ts');
  assert.match(media, /apiDelete/);
  assert.match(media, /ASSIGNMENT_DOC_SCHEMA_VERSION = 2/);
  assert.match(media, /deleteAssignmentMediaUpload/);
  assert.match(
    media,
    /`\$\{mediaBaseUrl\(scope\)\}\/\$\{encodeURIComponent\(assetId\)\}`/
  );
  assert.match(
    media,
    /\/api\/admin\/courses\/\$\{scope\.courseId\}\/assignments\/\$\{scope\.assignmentId\}\/media/
  );
  assert.match(
    media,
    /\/api\/me\/assignments\/\$\{scope\.assignmentId\}\/media/
  );
});

test('client removeUpload truly deletes ready/error assets and stays local otherwise', async () => {
  const media = await read('src/components/editor/media-upload.ts');
  const remove = media.slice(
    media.indexOf('const removeUpload = useCallback'),
    media.indexOf('const cancelProcessing = useCallback')
  );
  assert.match(remove, /skipRemote/);
  assert.match(remove, /!item\.assetId \|\| !item\.scope/);
  assert.match(
    remove,
    /deleteAssignmentMediaUpload\(item\.scope, item\.assetId\)/
  );
  assert.match(remove, /return \{ localId, assetId: item\.assetId \}/);
  // retry 只做本地移除，避免删除阻塞重试
  assert.match(media, /removeUpload\(localId, \{ skipRemote: true \}\)/);
});

test('editor removes matching doc nodes after a real delete and clarifies node removal', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /removeAssetNodesFromDoc/);
  assert.match(editor, /tr\.doc\.descendants/);
  assert.match(editor, /node\.type\.name === 'assetImage'/);
  assert.match(editor, /String\(node\.attrs\.assetId\) === assetId/);
  assert.match(editor, /removeUploadItem/);
  assert.match(editor, /void removeUploadItem\(item\.localId\)/);
  assert.match(editor, /aria-label="从正文移除"/);
  assert.match(editor, /不影响已保存的历史版本/);
});

test('editor supports admin-scope processing cancel and shows live quota hint', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /aria-label="取消处理"/);
  assert.match(editor, /item\.scope \? \(/);
  assert.match(editor, /本次已上传/);
  assert.match(editor, /\{ASSIGNMENT_MEDIA_MAX_COUNT\} 个 \/ 1 GB/);
  assert.match(editor, /删除后立即释放/);
  const media = await read('src/components/editor/media-upload.ts');
  assert.match(media, /cancelAdminAssignmentVideoProcessing/);
  assert.match(media, /cancel-processing/);
});

test('learner workspace shows scheduling fields and sends the schema version', async () => {
  const ws = await read('src/components/learner/assignment-workspace.tsx');
  assert.match(ws, /ASSIGNMENT_DOC_SCHEMA_VERSION/);
  assert.match(ws, /documentSchemaVersion: ASSIGNMENT_DOC_SCHEMA_VERSION/);
  assert.match(ws, /剩余提交次数/);
  assert.match(ws, /assignment\.availableFrom/);
  assert.match(ws, /assignment\.dueAt/);
  assert.match(ws, /assignment\.maxAttempts/);
  assert.match(ws, /提交后不可修改或撤回/);
  assert.match(ws, /最多 100[\s\S]*合计 ≤1 GB/);
});

// ── 阶段 3：图片行节点（assignment-media-lifecycle-fix-v1 §4.4） ─────────────

test('editor registers assetImageRow with a content DOM and row view', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /assetRowSpec\(\)/);
  assert.match(editor, /name: 'assetImageRow'/);
  assert.match(editor, /content: 'assetImage\{1,4\}'/);
  assert.match(editor, /NodeViewContent/);
  assert.match(editor, /AssetImageRowView/);
  assert.match(editor, /data-asset-row="image"/);
  assert.match(editor, /asset-image-row__content/);
});

test('editor wraps 2-4 selected images and unwraps rows', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /function wrapSelectedImagesInRow/);
  assert.match(editor, /images\.length < 2 \|\| images\.length > 4/);
  assert.match(editor, /hasOtherContent/);
  assert.match(editor, /insertContentAt\(\{ from, to \}, row\)/);
  assert.match(editor, /assetImageRow\.create/);
  assert.match(editor, /function unwrapAssetImageRow/);
  assert.match(editor, /tr\.replaceWith\(/);
  assert.match(editor, /取消并排/);
  assert.match(editor, /aria-label="取消并排"/);
});

test('multi-image upload auto-inserts rows and single images stay blocks', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /allImagesBatch/);
  assert.match(
    editor,
    /files\.every\(\(file\) => file\.type\.startsWith\('image\/'\)\)/
  );
  assert.match(editor, /chunkItems\(readyImages, 4\)/);
  assert.match(editor, /type: 'assetImageRow'/);
  assert.match(editor, /imageBlockContent/);
  assert.match(editor, /label="图片并排"/);
  assert.match(editor, /Images className="size-4"/);
});

test('client sanitize and clipboard support assetImageRow', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /DOC_NODE_TYPES = new Set\(\[[\s\S]*'assetImageRow'/);
  assert.match(editor, /node\.type === 'assetImageRow'/);
  assert.match(editor, /sanitizeAttrs\(node\)/);
  assert.match(editor, /data-asset-row="image"/);
});

test('readonly and grading render assetImageRow as a flex row', async () => {
  const readonly = await read('src/components/editor/readonly-doc.tsx');
  assert.match(readonly, /case 'assetImageRow':/);
  assert.match(readonly, /className="asset-image-row"/);
  assert.match(readonly, /<Block[\s\S]*node=\{child\}/);
  const css = await read('src/styles/globals.css');
  assert.match(css, /\.asset-image-row \{/);
  assert.match(css, /display: flex;/);
  assert.match(css, /\.asset-image-row figure \{/);
  assert.match(css, /max-height: 360px;/);
});

test('row-aware deletion removes the whole row for the last child (P1-1)', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /function deleteAssetNodeOrRow/);
  assert.match(editor, /parent\?\.type\.name === 'assetImageRow'/);
  assert.match(editor, /parent\.childCount === 1/);
  assert.match(editor, /tr\.delete\(rowStart, rowStart \+ rowNode\.nodeSize\)/);
  assert.match(editor, /tr\.doc\.childCount === 0/);
  assert.match(editor, /paragraph\.create\(\)/);
  assert.match(editor, /function removeAssetNodeFromDoc/);
  assert.match(
    editor,
    /onClick=\{\(\) => removeAssetNodeFromDoc\(editor, getPos\(\)\)\}/
  );
});

test('wrap rejects any non-image block in the selection (P1-2)', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  const wrap = editor.slice(
    editor.indexOf('function wrapSelectedImagesInRow'),
    editor.indexOf('/**\n * 把指定位置的图片行拆回独立块级图片')
  );
  assert.match(
    wrap,
    /node\.type\.name === 'paragraph' && node\.childCount === 0/
  );
  assert.match(wrap, /hasOtherContent = true;/);
  assert.match(wrap, /return false;/);
  assert.match(
    wrap,
    /images\.length < 2 \|\| images\.length > 4 \|\| hasOtherContent/
  );
});

test('row schema caps at 4 and sanitize trims/drops invalid rows (P2-4)', async () => {
  const editor = await read('src/components/editor/assignment-editor.tsx');
  assert.match(editor, /content: 'assetImage\{1,4\}'/);
  assert.match(editor, /content\?\.slice\(0, 4\)/);
  assert.match(
    editor,
    /if \(!content \|\| content\.length === 0\) return null;/
  );
  const policy = await read('src/modules/assignments/policy.ts');
  assert.match(policy, /图片行最多 4 张图片/);
});
