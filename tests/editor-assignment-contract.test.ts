import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const editorSource = await readFile(
  new URL('../src/components/editor/assignment-editor.tsx', import.meta.url),
  'utf8'
);
const mediaUploadSource = await readFile(
  new URL('../src/components/editor/media-upload.ts', import.meta.url),
  'utf8'
);
const assignmentFormSource = await readFile(
  new URL('../src/routes/admin/-assignment-form.tsx', import.meta.url),
  'utf8'
);
const readOnlySource = await readFile(
  new URL('../src/components/editor/readonly-doc.tsx', import.meta.url),
  'utf8'
);
const markdownSource = await readFile(
  new URL('../src/components/markdown-content.tsx', import.meta.url),
  'utf8'
);

test('assignment editor registers every persisted asset node', () => {
  assert.match(editorSource, /assetNodeSpec\('assetImage'\)/);
  assert.match(editorSource, /assetNodeSpec\('assetVideo'\)/);
  assert.match(editorSource, /assetNodeSpec\('assetFile'\)/);
});

test('asset React node views use the Tiptap node-view wrapper', () => {
  assert.match(editorSource, /NodeViewWrapper/);
  assert.match(editorSource, /<NodeViewWrapper[\s\S]*data-asset-type/);
});

test('asset clipboard HTML round-trips stable identifiers and display attributes', () => {
  assert.match(editorSource, /data-asset-id/);
  assert.match(editorSource, /getAttribute\(name\)/);
  assert.match(editorSource, /data-asset-label/);
  assert.match(editorSource, /data-asset-caption/);
});

test('table sanitization keeps merge and column-width structure', () => {
  assert.match(editorSource, /result\.colspan/);
  assert.match(editorSource, /result\.rowspan/);
  assert.match(editorSource, /result\.colwidth/);
});

test('unsupported editor content and clipboard payloads surface explicit errors', () => {
  assert.match(editorSource, /enableContentCheck:\s*true/);
  assert.match(editorSource, /onContentError/);
  assert.match(editorSource, /data-asset-type/);
  assert.match(editorSource, /无法粘贴|剪贴板|Clipboard/i);
});

test('table toolbar preserves cell selections for merge and split commands', () => {
  assert.match(
    editorSource,
    /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/
  );
});

test('table toolbar stays visible for text selections inside cells', () => {
  assert.match(
    editorSource,
    /const tableContextActive =[^;]*editor\.can\(\)\.addRowBefore\(\)/s
  );
  assert.match(editorSource, /\{tableContextActive \?/);
});

test('table toolbar rerenders when editor selection transactions change', () => {
  assert.match(editorSource, /useEditorState/);
  assert.match(
    editorSource,
    /useEditorState\(\{\s*editor,\s*selector:\s*\(\{ transactionNumber \}\) => transactionNumber/
  );
});

test('table toolbar recognizes cell selections as table context', () => {
  assert.match(
    editorSource,
    /editor\.state\.selection\s+instanceof\s+CellSelection/
  );
});

test('media uploads restore the editor selection before inserting nodes', () => {
  assert.match(editorSource, /uploadSelectionRef/);
  assert.match(editorSource, /getBookmark\(\)/);
});

test('media uploads preserve cell selections instead of coercing them to text ranges', () => {
  assert.match(editorSource, /SelectionBookmark/);
  assert.match(editorSource, /getBookmark\(\)/);
  assert.match(editorSource, /CellSelection/);
  assert.match(editorSource, /Selection\.near/);
  assert.match(editorSource, /setSelection/);
});

test('media uploads insert block nodes inside the selected table cell', () => {
  assert.match(editorSource, /tableCellInsertionPosition/);
  assert.match(editorSource, /cellNode\.content\.size/);
  assert.match(editorSource, /insertContentAt\(insertionPosition/);
});

test('assignment editor exposes media controls for a context or draft bootstrap', () => {
  assert.match(editorSource, /onEnsureMedia/);
  for (const label of ['上传图片', '上传视频', '上传附件']) {
    assert.match(editorSource, new RegExp(`label="${label}"`));
  }
});

test('assignment media previews use temporary browser URLs without persisting posters', () => {
  assert.match(editorSource, /EditorMediaContext\.Provider/);
  assert.match(editorSource, /getPreviewUrl/);
  assert.match(editorSource, /URL\.createObjectURL/);
  assert.match(editorSource, /URL\.revokeObjectURL/);
  assert.match(editorSource, /data-asset-preview="image"/);
  assert.match(editorSource, /data-asset-preview="video"/);
  assert.match(editorSource, /preload="metadata"/);
  assert.match(editorSource, /currentTime = 0/);
  assert.doesNotMatch(editorSource, /poster=/);
});

test('media drops use their pointer coordinates to place assets in the target cell', () => {
  assert.match(
    editorSource,
    /posAtCoords\(\{\s*left: event\.clientX,\s*top: event\.clientY,\s*\}\s*\);/
  );
  assert.match(editorSource, /tableCellInsertionPosition/);
  assert.match(editorSource, /insertContentAt\(insertionPosition/);
  assert.doesNotMatch(
    editorSource,
    /return resolved\.start\(depth\) \+ cellNode\.content\.size;/
  );
});

test('create-mode media bootstrapping never constructs an empty upload scope', () => {
  assert.match(assignmentFormSource, /onEnsureMedia/);
  assert.match(assignmentFormSource, /createdAssignmentIdFromResponse/);
  assert.match(assignmentFormSource, /assignments\/\$assignmentId\/edit/);
  assert.doesNotMatch(
    assignmentFormSource,
    /assignmentId: assignmentId \|\| ''/
  );
  assert.match(mediaUploadSource, /scope: UploadScope \| null/);
  assert.doesNotMatch(mediaUploadSource, /\/assignments\/\/media/);
});

test('assignment media uploads keep the scoped image, video, and attachment endpoints', () => {
  assert.match(mediaUploadSource, /Idempotency-Key/);
  assert.match(mediaUploadSource, /\/video\/authorize/);
  assert.match(mediaUploadSource, /\/video\/confirm/);
  assert.match(mediaUploadSource, /\/video\/cancel/);
  assert.match(mediaUploadSource, /form\.append\('file', file\)/);
  assert.match(editorSource, /\/media\/\$\{assetId\}\/access/);
});

test('read-only video poster is static, click opens in-app preview, download stays separate', () => {
  // Editor: download uses the access route; preview anchor opens inline.
  assert.match(editorSource, /getMediaUrl\(assetId, 'download'\)/);
  assert.match(editorSource, /preload="metadata"/);
  assert.doesNotMatch(editorSource, /window\.open\(previewUrl/);
  // Read-only (assignment-attachment-preview-v1): clicking the poster opens the
  // in-app MediaPreviewDialog instead of a new tab; the download button requests
  // the download disposition separately.
  assert.match(readOnlySource, /MediaPreviewDialog/);
  assert.match(readOnlySource, /onOpenPreview\?\.\(\{\s*kind: 'video'/);
  assert.match(readOnlySource, /aria-label=\{`播放/);
  assert.match(readOnlySource, /preload="metadata"/);
  assert.match(readOnlySource, /getMediaUrl\(assetId, 'download'\)/);
  assert.doesNotMatch(readOnlySource, /poster=/);
  const videoSection = readOnlySource.slice(
    readOnlySource.indexOf("node.type === 'assetVideo'")
  );
  assert.doesNotMatch(videoSection, /href=\{state\.url\}/);
  assert.doesNotMatch(videoSection, /target="_blank"/);
  assert.doesNotMatch(
    videoSection,
    /event\.preventDefault\(\);\s*download\(\)/
  );
});

test('media insertion appends after selected media nodes instead of silently replacing (R1)', () => {
  // R1 anchors: append semantics for media-node selections, deselection after
  // insertion, and the upload-list annotation that only body-referenced media
  // are submitted.
  assert.match(editorSource, /MEDIA_NODE_NAMES[\s\S]*assetImageRow/);
  assert.match(editorSource, /function mediaAppendPosition/);
  assert.match(editorSource, /function deselectMediaNode/);
  assert.match(editorSource, /insertContentAt\(appendPosition, content\)/);
  assert.match(editorSource, /deselectMediaNode\(editor\)/);
  assert.match(editorSource, /仅正文中引用的媒体会随作业提交/);
});

test('table uses Word-like fixed layout with resizable columns (2026-08-13)', () => {
  assert.match(editorSource, /Table\.configure\(\{ resizable: true \}\)/);
  assert.match(markdownSource, /\[&_table\]:table-fixed/);
  assert.match(markdownSource, /\[&_td_video\]:max-w-full/);
  assert.doesNotMatch(markdownSource, /supports-\[selector\(:has\(\*\)\)\]/);
});
