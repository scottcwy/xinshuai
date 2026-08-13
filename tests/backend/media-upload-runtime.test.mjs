import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { parseMultipartUpload } from '../../src/modules/media/multipart.ts';

function multipartBody(boundary, parts) {
  const chunks = [];
  for (const part of parts) {
    chunks.push(`--${boundary}\r\n`);
    chunks.push(
      `Content-Disposition: form-data; name="${part.name}"${
        part.filename ? `; filename="${part.filename}"` : ''
      }\r\n`
    );
    if (part.filename) {
      chunks.push(`Content-Type: ${part.contentType}\r\n`);
    }
    chunks.push('\r\n');
    chunks.push(part.value);
    chunks.push('\r\n');
  }
  chunks.push(`--${boundary}--\r\n`);
  return Buffer.concat(
    chunks.map((chunk) => (Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
  );
}

function chunkedBody(value, chunkSizes) {
  let offset = 0;
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= value.length) {
        controller.close();
        return;
      }
      const size = chunkSizes[index++ % chunkSizes.length];
      controller.enqueue(value.subarray(offset, offset + size));
      offset += size;
    },
  });
}

function requestFor(body, boundary, chunkSizes) {
  return new Request('http://localhost/api/upload', {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body: chunkedBody(body, chunkSizes),
    duplex: 'half',
  });
}

test('multipart upload preserves fields and streams file bytes across chunk boundaries', async () => {
  const boundary = '----codex-media-boundary';
  const fileBytes = Buffer.from('PNG-like bytes with a boundary-safe payload');
  const body = multipartBody(boundary, [
    { name: 'kind', value: 'image' },
    { name: 'title', value: '首页封面' },
    {
      name: 'file',
      filename: 'cover.png',
      contentType: 'image/png',
      value: fileBytes,
    },
  ]);
  const tempDir = await mkdtemp(join(tmpdir(), 'staraigc-multipart-'));

  try {
    const upload = await parseMultipartUpload(
      requestFor(body, boundary, [1, 2, 3, 5, 8]),
      { tempDir, maxFileBytes: 1024 }
    );
    assert.deepEqual(upload.fields, { kind: 'image', title: '首页封面' });
    assert.equal(upload.file.filename, 'cover.png');
    assert.equal(upload.file.mimeType, 'image/png');
    assert.equal(upload.file.sizeBytes, fileBytes.length);
    assert.equal(
      upload.file.sha256,
      createHash('sha256').update(fileBytes).digest('hex')
    );
    assert.deepEqual(await readFile(upload.file.tempPath), fileBytes);
    await rm(upload.file.tempPath, { force: true });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('multipart size rejection removes the temporary file', async () => {
  const boundary = '----codex-media-size-boundary';
  const body = multipartBody(boundary, [
    { name: 'kind', value: 'attachment' },
    {
      name: 'file',
      filename: 'large.pdf',
      contentType: 'application/pdf',
      value: Buffer.alloc(32, 7),
    },
  ]);
  const tempDir = await mkdtemp(join(tmpdir(), 'staraigc-multipart-'));

  try {
    await assert.rejects(
      parseMultipartUpload(requestFor(body, boundary, [2, 4, 1]), {
        tempDir,
        maxFileBytes: 8,
      }),
      (error) => error.code === 'MEDIA_SIZE_LIMIT'
    );
    assert.deepEqual(await readdir(tempDir), []);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('multipart runs the before-file hook before opening or consuming file bytes', async () => {
  const boundary = '----codex-media-preflight-boundary';
  const fileBytes = Buffer.from('preflight bytes');
  const body = multipartBody(boundary, [
    { name: 'kind', value: 'video' },
    { name: 'title', value: '课程视频' },
    {
      name: 'file',
      filename: 'lesson.mp4',
      contentType: 'video/mp4',
      value: fileBytes,
    },
  ]);
  const tempDir = await mkdtemp(join(tmpdir(), 'staraigc-multipart-'));
  let hookCalled = false;

  try {
    const upload = await parseMultipartUpload(
      requestFor(body, boundary, [1, 2, 3]),
      {
        tempDir,
        maxFileBytes: 1024,
        beforeFile: async ({ fields, filename, mimeType }) => {
          hookCalled = true;
          assert.deepEqual(fields, { kind: 'video', title: '课程视频' });
          assert.equal(filename, 'lesson.mp4');
          assert.equal(mimeType, 'video/mp4');
          assert.deepEqual(await readdir(tempDir), []);
        },
      }
    );
    assert.equal(hookCalled, true);
    await rm(upload.file.tempPath, { force: true });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('multipart maps an unwritable temp directory to a storage error', async (t) => {
  if (process.getuid?.() === 0) {
    t.skip('root can write to mode-restricted directories');
    return;
  }

  const boundary = '----codex-media-permission-boundary';
  const body = multipartBody(boundary, [
    {
      name: 'file',
      filename: 'cover.png',
      contentType: 'image/png',
      value: Buffer.from('PNG-like bytes'),
    },
    { name: 'kind', value: 'image' },
    { name: 'title', value: '权限检查' },
  ]);
  const tempDir = await mkdtemp(join(tmpdir(), 'staraigc-multipart-'));

  try {
    await chmod(tempDir, 0o500);
    await assert.rejects(
      parseMultipartUpload(requestFor(body, boundary, [2, 4, 1]), {
        tempDir,
        maxFileBytes: 1024,
      }),
      (error) =>
        error.code === 'MEDIA_TEMP_STORAGE_UNAVAILABLE' &&
        error.message === '媒体临时目录不可写'
    );
  } finally {
    await chmod(tempDir, 0o700).catch(() => undefined);
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('multipart enforces total bytes, part count, and field count', async () => {
  const boundary = '----codex-media-bounds';
  const parts = [
    { name: 'one', value: '1' },
    { name: 'two', value: '2' },
    {
      name: 'file',
      filename: 'note.txt',
      contentType: 'text/plain',
      value: Buffer.from('hello'),
    },
  ];
  const body = multipartBody(boundary, parts);
  const tempDir = await mkdtemp(join(tmpdir(), 'staraigc-multipart-'));
  try {
    await assert.rejects(
      parseMultipartUpload(requestFor(body, boundary, [3, 5]), {
        tempDir,
        maxFileBytes: 1024,
        maxTotalBytes: body.length - 1,
      }),
      (error) => error.code === 'MEDIA_SIZE_LIMIT'
    );
    await assert.rejects(
      parseMultipartUpload(requestFor(body, boundary, [3, 5]), {
        tempDir,
        maxFileBytes: 1024,
        maxParts: 2,
      }),
      (error) => error.code === 'MEDIA_UPLOAD_INVALID'
    );
    await assert.rejects(
      parseMultipartUpload(requestFor(body, boundary, [3, 5]), {
        tempDir,
        maxFileBytes: 1024,
        maxFields: 1,
      }),
      (error) => error.code === 'MEDIA_UPLOAD_INVALID'
    );
    assert.deepEqual(await readdir(tempDir), []);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('multipart upload recovers UTF-8 Chinese filenames from real browser bytes', async () => {
  const boundary = '----codex-media-cn-boundary';
  const chineseFilename = '截屏2026-08-13 21.03.05.png';
  const fileBytes = Buffer.from('PNG-like bytes with a Chinese filename');
  // 真实浏览器行为：multipart 头按 UTF-8 字节写入中文文件名。
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="`,
      'utf8'
    ),
    Buffer.from(chineseFilename, 'utf8'),
    Buffer.from(`"\r\nContent-Type: image/png\r\n\r\n`, 'utf8'),
    fileBytes,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ]);
  const tempDir = await mkdtemp(join(tmpdir(), 'staraigc-multipart-'));
  let hookFilename = null;

  try {
    const upload = await parseMultipartUpload(
      requestFor(body, boundary, [1, 2, 3, 5, 8]),
      {
        tempDir,
        maxFileBytes: 1024,
        beforeFile: async ({ filename }) => {
          hookFilename = filename;
        },
      }
    );
    assert.equal(upload.file.filename, chineseFilename);
    assert.equal(hookFilename, chineseFilename);
    await rm(upload.file.tempPath, { force: true });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
