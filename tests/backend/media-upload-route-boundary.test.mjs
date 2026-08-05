import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('upload routes delegate multipart parsing and never call request.formData', async () => {
  const admin = await read('src/routes/api/admin/media-assets/index.ts');
  const attachments = await read('src/routes/api/me/attachments.ts');
  assert.doesNotMatch(admin, /request\.formData\(\)/);
  assert.doesNotMatch(attachments, /request\.formData\(\)/);
  assert.match(admin, /parseAdminMediaUpload/);
  assert.match(attachments, /parseAttachmentUpload/);
});

test('upload route errors use the frozen media HTTP status mapping', async () => {
  const resp = await read('src/lib/resp.ts');
  for (const code of [
    'IDEMPOTENCY_CONFLICT',
    'MEDIA_UPLOAD_IN_PROGRESS',
    'MEDIA_UPLOAD_BUSY',
    'MEDIA_SIZE_LIMIT',
    'MEDIA_MALWARE_DETECTED',
    'MEDIA_SCAN_UNAVAILABLE',
    'MEDIA_STORAGE_UNAVAILABLE',
    'ATTACHMENT_PENDING_LIMIT',
    'ATTACHMENT_RATE_LIMITED',
  ]) {
    assert.match(resp, new RegExp(`${code}:`));
  }
});

test('upload route replay stores inner data and returns the standard response envelope', async () => {
  const admin = await read('src/routes/api/admin/media-assets/index.ts');
  const attachments = await read('src/routes/api/me/attachments.ts');
  assert.match(admin, /respData\(uploadRequest\.response/);
  assert.match(attachments, /respData\(uploadRequest\.response/);
});

test('upload routes do not return arbitrary exception messages', async () => {
  for (const path of [
    'src/routes/api/admin/media-assets/index.ts',
    'src/routes/api/me/attachments.ts',
    'src/routes/api/me/images.ts',
  ]) {
    const source = await read(path);
    const handler = source.slice(
      source.indexOf('function uploadErrorResponse'),
      source.indexOf('function uploadBoundaryError')
    );
    assert.doesNotMatch(handler, /typed\?\.message|message\s*,\s*init/);
  }
});
