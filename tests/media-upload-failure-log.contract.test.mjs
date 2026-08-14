/**
 * media-upload-error-logging-v1 契约测试。
 *
 * 静态断言：
 *  - 4 个 Node 上传路由（me/images、admin/media-assets、学员/管理端作业图片）
 *    的失败集中处理点（catch 内、返回错误之前）都调用 logMediaUploadFailure；
 *  - 日志 helper 只输出白名单字段、message/filename 截断、且代码不引用任何
 *    请求体 / cookie / authorization / token / 密钥（脱敏静态检查）。
 *
 * 行为断言：
 *  - 本地构造 MIME 不匹配的上传（JPEG 头声明 image/png）→ validateAndUploadMedia
 *    在对象存储/DB 之前抛 MEDIA_MIME_MISMATCH；
 *  - 经 logMediaUploadFailure 输出的容器 stdout 为单行 JSON，含
 *    event/code/message/endpointScope/filename/sizeBytes/actorId，且无其他字段。
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const HELPER = 'src/modules/media/upload-failure-log.ts';

const UPLOAD_ROUTES = [
  {
    file: 'src/routes/api/me/images.ts',
    scope: 'me-images',
  },
  {
    file: 'src/routes/api/admin/media-assets/index.ts',
    scope: 'admin-media-assets',
  },
  {
    file: 'src/routes/api/me/assignments/$assignmentId/media.ts',
    scope: 'assignment',
  },
  {
    file: 'src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media.ts',
    scope: 'assignment',
  },
];

test('日志 helper 只输出白名单字段并截断 message/filename', async () => {
  const source = await read(HELPER);
  assert.match(source, /MESSAGE_MAX_LENGTH = 500/);
  assert.match(source, /FILENAME_MAX_LENGTH = 200/);
  assert.match(source, /event: 'media\.upload\.failed'/);
  assert.match(source, /console\.error\(\s*JSON\.stringify\(/);
  // 白名单构造：字段只出现在 JSON.stringify 对象内，且绝不整体序列化输入对象。
  const jsonBlock =
    source.match(/JSON\.stringify\(\{([\s\S]*?)\}\)/)?.[1] ?? '';
  for (const field of [
    'code',
    'message',
    'endpointScope',
    'filename',
    'sizeBytes',
    'actorId',
  ]) {
    assert.match(
      jsonBlock,
      new RegExp(`\\b${field}\\b\\s*[,:]`),
      `JSON 输出缺少字段 ${field}`
    );
  }
  assert.doesNotMatch(source, /JSON\.stringify\(\s*input\b/);
});

test('日志 helper 脱敏：代码不引用请求体/cookie/authorization/token/密钥/headers', async () => {
  const source = await read(HELPER);
  // 只检查代码，不检查注释（注释允许描述脱敏策略本身）。
  const codeOnly = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(
    codeOnly,
    /cookie|authorization|request\.|headers|token|secret|apiKey|accessKey/i,
    '日志 helper 不得引用任何敏感来源'
  );
  assert.doesNotMatch(
    codeOnly,
    /request\.(body|text|json)|new Request|readable/i,
    '日志 helper 不得读取请求体'
  );
});

for (const route of UPLOAD_ROUTES) {
  test(`${route.file} 失败集中处理点在返回错误前调用 logMediaUploadFailure`, async () => {
    const source = await read(route.file);
    assert.match(
      source,
      /import \{ logMediaUploadFailure \} from '@\/modules\/media\/upload-failure-log'/,
      '缺少 helper 导入'
    );
    // log 调用必须在 catch 块内、第一个 return 之前（claimed 分支也必须带日志）。
    assert.match(
      source,
      /catch \(error\) \{((?!return)[\s\S])*?logMediaUploadFailure\(\{/,
      'catch 块内 log 调用必须出现在第一个 return 之前'
    );
    assert.equal(
      (source.match(/logMediaUploadFailure\(\{/g) ?? []).length,
      1,
      '每个路由文件必须恰好一次 logMediaUploadFailure 调用'
    );
    assert.match(
      source,
      new RegExp(`endpointScope: '${route.scope}'`),
      `endpointScope 应为 ${route.scope}`
    );
    assert.match(
      source,
      /logMediaUploadFailure\(\{[\s\S]*?error,[\s\S]*?filename:[\s\S]*?sizeBytes:[\s\S]*?actorId/,
      '日志调用应包含 error/filename/sizeBytes/actorId'
    );
  });
}

test('本地 MIME 不匹配上传 → MEDIA_MIME_MISMATCH 且日志输出一行 JSON', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'media-upload-fail-'));
  const previousEnv = {
    MEDIA_TEMP_DIR: process.env.MEDIA_TEMP_DIR,
    MEDIA_CLAMAV_HOST: process.env.MEDIA_CLAMAV_HOST,
    MEDIA_CLAMAV_PORT: process.env.MEDIA_CLAMAV_PORT,
  };
  process.env.MEDIA_TEMP_DIR = tempDir;
  process.env.MEDIA_CLAMAV_HOST = '';
  process.env.MEDIA_CLAMAV_PORT = '0';
  try {
    const { validateAndUploadMedia } =
      await import('../src/modules/media/upload-service.ts');
    const { logMediaUploadFailure } =
      await import('../src/modules/media/upload-failure-log.ts');

    const file = join(tempDir, 'mismatch.png');
    // 真实内容为 JPEG 头，声明 image/png → MEDIA_MIME_MISMATCH（对象存储/DB 之前即失败）。
    await writeFile(
      file,
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
    );

    let error;
    try {
      await validateAndUploadMedia({
        actorId: '11111111-1111-4111-8111-111111111111',
        endpointScope: 'me-images',
        kind: 'image',
        title: 'mismatch',
        uploadRequestId: '22222222-2222-4222-8222-222222222222',
        parsed: {
          fields: { kind: 'image', title: 'mismatch' },
          file: {
            filename: 'photo.png',
            mimeType: 'image/png',
            sha256: 'a'.repeat(64),
            sizeBytes: 10,
            tempPath: file,
          },
        },
      });
    } catch (caught) {
      error = caught;
    }
    assert.ok(error, 'MIME 不匹配上传应抛出错误');
    assert.equal(error.code, 'MEDIA_MIME_MISMATCH');

    const lines = [];
    const original = console.error;
    console.error = (...args) => lines.push(args.join(' '));
    try {
      logMediaUploadFailure({
        error,
        endpointScope: 'me-images',
        filename: 'photo.png',
        sizeBytes: 10,
        actorId: '11111111-1111-4111-8111-111111111111',
      });
    } finally {
      console.error = original;
    }

    assert.equal(lines.length, 1, '每个失败请求只输出一行日志');
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.event, 'media.upload.failed');
    assert.equal(parsed.code, 'MEDIA_MIME_MISMATCH');
    assert.equal(parsed.endpointScope, 'me-images');
    assert.equal(parsed.filename, 'photo.png');
    assert.equal(parsed.sizeBytes, 10);
    assert.equal(parsed.actorId, '11111111-1111-4111-8111-111111111111');
    assert.deepEqual(
      Object.keys(parsed).sort(),
      [
        'actorId',
        'code',
        'endpointScope',
        'event',
        'filename',
        'message',
        'sizeBytes',
      ],
      '日志只含白名单字段'
    );
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('超长 message/filename 被截断', async () => {
  const { logMediaUploadFailure } =
    await import('../src/modules/media/upload-failure-log.ts');
  const error = new Error('x'.repeat(2000));
  error.code = 'MEDIA_MIME_MISMATCH';
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.join(' '));
  try {
    logMediaUploadFailure({
      error,
      endpointScope: 'assignment',
      filename: 'y'.repeat(2000),
      sizeBytes: 123,
      actorId: 'u1',
    });
  } finally {
    console.error = original;
  }
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.message.length, 500);
  assert.equal(parsed.filename.length, 200);
});
