import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function read(relativePath) {
  return readFile(new URL(relativePath, root), 'utf8');
}

async function readSourceTree(relativeDirectory) {
  const entries = await readdir(new URL(relativeDirectory, root), {
    withFileTypes: true,
  });
  const sources = await Promise.all(
    entries.map((entry) => {
      const relativePath = `${relativeDirectory}${entry.name}`;
      if (entry.isDirectory()) return readSourceTree(`${relativePath}/`);
      return /\.tsx?$/.test(entry.name) ? read(relativePath) : '';
    })
  );
  return sources.flat(Infinity).join('\n');
}

function placeholders(value) {
  return [...value.matchAll(/\{([A-Za-z0-9_]+)\}/g)]
    .map((match) => match[1])
    .sort();
}

test('admin message sources keep keys and placeholders aligned', async () => {
  const [enSource, zhSource] = await Promise.all([
    read('messages/en.json'),
    read('messages/zh.json'),
  ]);
  const en = JSON.parse(enSource);
  const zh = JSON.parse(zhSource);
  const enKeys = Object.keys(en).sort();
  const zhKeys = Object.keys(zh).sort();

  assert.deepEqual(enKeys, zhKeys);

  for (const key of enKeys) {
    assert.deepEqual(
      placeholders(en[key]),
      placeholders(zh[key]),
      `placeholder mismatch for ${key}`
    );
  }

  for (const key of enKeys.filter((key) => key.startsWith('admin.'))) {
    assert.equal(
      en[key],
      zh[key],
      `default admin text is not localized: ${key}`
    );
  }
});

test('admin user-facing fallbacks use the Chinese brand and copy', async () => {
  const [
    config,
    adminIndex,
    adminState,
    tickets,
    inviteCodes,
    tableLabels,
    uploader,
    testSpecs,
    testRunner,
    builtWith,
    richTextEditor,
    adminLabels,
    adminPosts,
    adminRouteSources,
  ] = await Promise.all([
    read('src/config/index.ts'),
    read('src/routes/admin/index.tsx'),
    read('src/components/admin/admin-state.tsx'),
    read('src/routes/admin/tickets.tsx'),
    read('src/routes/admin/invite-codes.tsx'),
    read('src/components/admin/admin-labels.ts'),
    read('src/components/image-uploader.tsx'),
    read('src/modules/config/settings-test-specs.ts'),
    read('src/modules/config/settings-test.ts'),
    read('src/components/built-with-shipany.tsx'),
    read('src/components/rich-text-editor.tsx'),
    read('src/components/admin/admin-labels.ts'),
    read('src/routes/admin/posts.tsx'),
    readSourceTree('src/routes/admin/'),
  ]);

  assert.match(
    config,
    /app_name: publicEnv\('VITE_APP_NAME'\) \?\? '浮光 AIGC'/
  );
  assert.doesNotMatch(adminIndex, /内部 Dashboard/);
  assert.doesNotMatch(adminState, /内部 Dashboard|>Endpoint</);
  assert.doesNotMatch(adminRouteSources, /内部 Dashboard|>Endpoint</);
  assert.doesNotMatch(tickets, /['"]Failed['"]/);
  assert.doesNotMatch(inviteCodes, /['"]Failed['"]/);
  assert.match(tableLabels, /admin\.table/);
  assert.match(tableLabels, /adminErrorMessage/);
  assert.match(uploader, /localizeUploadMessage/);
  assert.doesNotMatch(
    testSpecs,
    /shipany-settings-test\.txt|Recipient email|Test checkout|Amount \(cents\)|Currency|Description|Test filename|Reply with a short greeting\.|a small red cube|label: 'Model'|label: 'Prompt'/
  );
  assert.doesNotMatch(testRunner, /ShipAny|shipany-settings-test/);
  assert.match(builtWith, /浮光 AIGC/);
  assert.doesNotMatch(builtWith, />ShipAny</);
  assert.match(adminLabels, /admin\.editor/);
  assert.match(adminPosts, /adminEditorLabels/);
  assert.doesNotMatch(
    richTextEditor,
    /label="(?:Bold|Italic|Strikethrough|Inline code|Heading 2|Heading 3|Bullet list|Ordered list|Blockquote|Code block|Link|Remove link|Insert image|Horizontal rule|Undo|Redo)"/
  );
  assert.doesNotMatch(richTextEditor, /toast\.error\(['"]Upload failed['"]\)/);

  const adminApiSources = await readSourceTree('src/routes/api/admin/');
  assert.doesNotMatch(
    adminApiSources,
    /['"`](?:Unauthorized|Forbidden|Internal error|Invalid body|ID is required|Invalid status|code, resource, action, and title are required)['"`]/
  );
});

test('admin production copy does not expose implementation-stage language', async () => {
  const [adminState, adminRouteSources] = await Promise.all([
    read('src/components/admin/admin-state.tsx'),
    readSourceTree('src/routes/admin/'),
  ]);
  const productionCopy = `${adminState}\n${adminRouteSources}`;

  for (const internalTerm of [
    /后端/,
    /契约/,
    /固定字段 Schema|Schema v/,
    /V1 管理模型/,
    /当前 API/,
    /权限码/,
    /docs\/backend/,
    /软删除/,
    /sourceType=order/,
  ]) {
    assert.doesNotMatch(
      productionCopy,
      internalTerm,
      `admin copy exposes implementation term: ${internalTerm.source}`
    );
  }
});
