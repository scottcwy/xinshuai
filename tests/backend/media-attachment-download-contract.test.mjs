import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

async function exists(path) {
  await access(new URL(path, root));
}

async function read(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('submission attachment download token routes exist', async () => {
  await Promise.all([
    exists(
      'src/routes/api/me/submission-attachments/$attachmentId/download-token.ts'
    ),
    exists(
      'src/routes/api/admin/submission-attachments/$attachmentId/download-token.ts'
    ),
  ]);
});

test('download authorization is submission-scoped and uses short R2 URLs', async () => {
  const [me, admin, service, r2] = await Promise.all([
    read(
      'src/routes/api/me/submission-attachments/$attachmentId/download-token.ts'
    ),
    read(
      'src/routes/api/admin/submission-attachments/$attachmentId/download-token.ts'
    ),
    read('src/modules/media/download-service.ts'),
    read('src/modules/media/r2.ts'),
  ]);

  assert.match(me, /requireActiveSessionUser/);
  assert.match(admin, /requireCoursePermission/);
  assert.match(admin, /submissions\.read/);
  assert.match(service, /submissionAttachment/);
  assert.match(service, /submission/);
  assert.match(service, /sourceKey/);
  assert.match(service, /ownerUserId/);
  assert.match(service, /responseContentDisposition/);
  assert.match(service, /expiresAt/);
  assert.match(r2, /createR2SignedGetUrl/);
});
