import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const doc = (content) => ({ type: 'doc', content });
const paragraph = (text) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

test('submission content_doc shares the assignment whitelist and fails closed', async () => {
  const policy = await import('../../src/modules/submissions/policy.ts');

  const valid = policy.assertSubmissionContentDoc(
    doc([
      paragraph('我的回答'),
      { type: 'assetVideo', attrs: { assetId: 'vid-1' } },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [{ type: 'tableCell', content: [paragraph('cell')] }],
          },
        ],
      },
    ])
  );
  assert.equal(valid.type, 'doc');

  assert.throws(
    () => policy.assertSubmissionContentDoc(null),
    (error) => error.code === 'SUBMISSION_CONTENT_INVALID'
  );
  assert.throws(
    () => policy.assertSubmissionContentDoc(doc([])),
    (error) => error.code === 'SUBMISSION_CONTENT_REQUIRED'
  );
  assert.throws(
    () => policy.assertSubmissionContentDoc(doc([{ type: 'iframe' }])),
    (error) => error.code === 'SUBMISSION_CONTENT_INVALID'
  );
  // Docs beyond the shared 100k assignment limit are rejected (invalid).
  assert.throws(
    () =>
      policy.assertSubmissionContentDoc(doc([paragraph('x'.repeat(100_001))])),
    (error) => error.code === 'SUBMISSION_CONTENT_INVALID'
  );
});

test('legacy HTML submissions convert to safe paragraph projections', async () => {
  const policy = await import('../../src/modules/submissions/policy.ts');
  const converted = policy.htmlToSubmissionDoc(
    '<p>第一行<br>第二行</p><script>alert(1)</script><p>第三行</p>'
  );
  assert.equal(converted.type, 'doc');
  const texts = converted.content.map((node) => node.content[0].text);
  assert.deepEqual(texts, ['第一行', '第二行', '第三行']);
  assert.ok(!JSON.stringify(converted).includes('script'));
  assert.throws(
    () => policy.htmlToSubmissionDoc('<p>   </p>'),
    (error) => error.code === 'SUBMISSION_CONTENT_REQUIRED'
  );
});

test('submission document schema version defaults to 1 and validates', async () => {
  const policy = await import('../../src/modules/submissions/policy.ts');
  assert.equal(policy.assertSubmissionDocumentSchemaVersion(undefined), 1);
  assert.equal(policy.assertSubmissionDocumentSchemaVersion(null), 1);
  assert.equal(policy.assertSubmissionDocumentSchemaVersion(2), 2);
  assert.throws(
    () => policy.assertSubmissionDocumentSchemaVersion(0),
    (error) => error.code === 'SUBMISSION_CONTENT_INVALID'
  );
  assert.throws(
    () => policy.assertSubmissionDocumentSchemaVersion('x'),
    (error) => error.code === 'SUBMISSION_CONTENT_INVALID'
  );
});

test('submission service persists content_doc and extracts media from the doc', async () => {
  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /assertSubmissionContentDoc\(input\.contentDoc\)/);
  assert.match(service, /htmlToSubmissionDoc\(assertSubmissionContent/);
  assert.match(service, /extractAssetReferences\(contentDoc\)/);
  assert.match(service, /assertMediaReferences\(\{/);
  assert.match(service, /learnerOwnerId: input\.userId/);
  assert.match(service, /contentDoc,\n\s*documentSchemaVersion,/s);
  assert.match(
    service,
    /innerJoin\(mediaAsset, eq\(mediaAsset\.id, submissionAttachment\.assetId\)\)/
  );
  assert.match(service, /assignment-media\/\$\{input\.userId\}\//);
  assert.doesNotMatch(service, /attachments\/\$\{input\.userId\}\//);
  // Client HTML is never the security source for new submissions.
  assert.doesNotMatch(service, /attachmentAssetIds/);
});

test('submission binding is restricted to the current assignment and unexpired pending assets', async () => {
  const service = await read('src/modules/submissions/service.ts');
  const createStart = service.indexOf('export async function createSubmission');
  const createEnd = service.indexOf(
    'export async function listSubmissionsForLearner',
    createStart
  );
  const createSection = service.slice(createStart, createEnd);

  assert.ok(createStart >= 0, 'submission creation service must exist');
  assert.ok(createEnd > createStart, 'submission creation boundary is invalid');
  assert.match(service, /mediaUploadSession/);
  assert.match(service, /eq\(mediaUploadSession\.scopeType, 'assignment'\)/);
  assert.match(service, /session\.scopeId !== input\.assignmentId/);
  assert.match(service, /session\.status !== 'completed'/);
  assert.match(createSection, /eq\(mediaAsset\.ownerUserId, input\.userId\)/);
  assert.match(createSection, /eq\(mediaAsset\.status, 'ready'\)/);
  assert.match(
    createSection,
    /gt\(mediaAsset\.pendingExpiresAt, submittedAt\)/
  );

  const pendingCheck = createSection.indexOf('const pendingExpiresAt');
  const scopeCheck = createSection.indexOf(
    'await assertSubmissionMediaScope(tx'
  );
  const claim = createSection.indexOf('.update(mediaAsset)');
  const submissionInsert = createSection.indexOf('tx.insert(submission)');
  const attachmentInsert = createSection.indexOf(
    'tx.insert(submissionAttachment)'
  );
  assert.ok(pendingCheck >= 0, 'pending expiration must be checked');
  assert.ok(scopeCheck > pendingCheck, 'scope must follow pending validation');
  assert.ok(claim > scopeCheck, 'asset claim must follow scope validation');
  assert.ok(
    submissionInsert > claim,
    'submission must be inserted only after the asset claim'
  );
  assert.ok(
    attachmentInsert > submissionInsert,
    'attachment relations must be inserted with the submission'
  );
});
