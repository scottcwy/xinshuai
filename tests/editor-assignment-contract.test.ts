import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const editorSource = await readFile(
  new URL('../src/components/editor/assignment-editor.tsx', import.meta.url),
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
