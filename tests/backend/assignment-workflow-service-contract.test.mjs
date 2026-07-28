import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

const read = (path) => readFile(new URL(path, root), 'utf8');

const doc = (content) => ({ type: 'doc', content });
const paragraph = (text, marks) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, ...(marks ? { marks } : {}) }],
});

test('assignment content policy enforces the restricted Tiptap whitelist', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');

  const valid = policy.assertAssignmentContentDoc(
    doc([
      paragraph('hello', [{ type: 'bold' }]),
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'title' }],
      },
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [paragraph('item')] }],
      },
    ])
  );
  assert.equal(valid.type, 'doc');

  const rejects = (input) =>
    assert.throws(
      () => policy.assertAssignmentContentDoc(input),
      (error) => error.code === 'ASSIGNMENT_CONTENT_INVALID'
    );
  rejects(null);
  rejects(doc([]));
  rejects(doc([{ type: 'paragraph', content: [] }]));
  rejects(doc([{ type: 'image', attrs: { src: 'https://x' } }]));
  rejects(doc([paragraph('x', [{ type: 'underline' }])]));
  rejects(
    doc([
      paragraph('x', [
        { type: 'link', attrs: { href: 'javascript:alert(1)' } },
      ]),
    ])
  );
  rejects(
    doc([
      paragraph('x', [{ type: 'link', attrs: { href: 'http://insecure' } }]),
    ])
  );
  rejects(doc([{ type: 'doc', content: [paragraph('nested root')] }]));

  // Feedback shares the whitelist but strikethrough is not allowed (spec §4).
  assert.throws(
    () => policy.assertFeedbackDoc(doc([paragraph('x', [{ type: 'strike' }])])),
    (error) => error.code === 'SUBMISSION_REVIEW_INVALID'
  );
  policy.assertFeedbackDoc(doc([paragraph('ok', [{ type: 'bold' }])]));
  assert.doesNotThrow(() =>
    policy.assertAssignmentContentDoc(
      doc([paragraph('x', [{ type: 'strike' }])])
    )
  );
});

test('doc serializers mirror legacy columns with escaped html', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');
  const input = doc([
    paragraph('<b>Hi</b>', [{ type: 'bold' }]),
    paragraph('link', [{ type: 'link', attrs: { href: 'https://a.example' } }]),
  ]);
  assert.equal(policy.serializeDocToText(input), '<b>Hi</b>\nlink');
  const html = policy.serializeDocToHtml(input);
  assert.match(html, /<p><strong>&lt;b&gt;Hi&lt;\/b&gt;<\/strong><\/p>/);
  assert.match(html, /<a href="https:\/\/a\.example">link<\/a>/);
  assert.doesNotMatch(html, /<b>Hi<\/b>/);
});

test('schedule, attachment, and invalidation policies fail closed', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');

  const schedule = policy.normalizeScheduleInput({
    availableFrom: '2026-01-01T00:00:00.000Z',
    dueAt: null,
    maxAttempts: 3,
  });
  assert.ok(schedule.availableFrom instanceof Date);
  assert.equal(schedule.dueAt, null);
  assert.equal(schedule.maxAttempts, 3);
  assert.throws(
    () => policy.normalizeScheduleInput({ maxAttempts: 0 }),
    (error) => error.code === 'ASSIGNMENT_SCHEDULE_INVALID'
  );
  assert.throws(
    () =>
      policy.assertScheduleWindow(
        new Date('2026-02-01T00:00:00Z'),
        new Date('2026-01-01T00:00:00Z')
      ),
    (error) => error.code === 'ASSIGNMENT_SCHEDULE_INVALID'
  );

  const attachments = policy.assertVersionAttachmentsPayload([
    { assetId: 'a1', type: 'image', title: '图一' },
    { assetId: 'a2', type: 'video' },
  ]);
  assert.equal(attachments.length, 2);
  assert.throws(
    () =>
      policy.assertVersionAttachmentsPayload([
        { assetId: 'a1', type: 'image' },
        { assetId: 'a1', type: 'video' },
      ]),
    (error) => error.code === 'ASSIGNMENT_ATTACHMENT_INVALID'
  );
  assert.throws(
    () =>
      policy.assertVersionAttachmentsPayload([{ assetId: 'a1', type: 'pdf' }]),
    (error) => error.code === 'ASSIGNMENT_ATTACHMENT_INVALID'
  );
  assert.throws(
    () =>
      policy.assertAttachmentAssetsUsable(
        [{ assetId: 'a1', type: 'image', title: null }],
        [{ id: 'a1', kind: 'video' }]
      ),
    (error) => error.code === 'ASSIGNMENT_ATTACHMENT_INVALID'
  );
  assert.throws(
    () =>
      policy.assertAttachmentsReadyForPublish([
        { id: 'a1', status: 'processing' },
      ]),
    (error) => error.code === 'ASSIGNMENT_PUBLISH_BLOCKED'
  );

  assert.throws(
    () => policy.assertInvalidationReason('   '),
    (error) => error.code === 'REVIEW_INVALIDATION_INVALID'
  );
  assert.equal(
    policy.assertInvalidationReason(' 评分依据有误 '),
    '评分依据有误'
  );
});

test('assignment service owns versioning, publish gating, M:N bindings, and review invalidation', async () => {
  const service = await read('src/modules/assignments/service.ts');
  for (const symbol of [
    'export async function listCourseAssignments',
    'export async function createAssignment',
    'export async function getAssignmentDetail',
    'export async function updateAssignment',
    'export async function publishAssignment',
    'export async function restoreAssignmentVersion',
    'export async function listAssignmentVersions',
    'export async function softDeleteAssignment',
    'export async function updateLessonAssignments',
    'export async function listAssignmentSubmissionsForGrading',
    'export async function invalidateSubmissionReview',
    'export async function getAssignmentCourseId',
    'export async function getLessonCourseId',
    'export async function getSubmissionReviewCourseId',
  ]) {
    assert.match(service, new RegExp(symbol.replace(/[()]/g, '\\$&')), symbol);
  }
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /auditLog/);
  assert.match(service, /VERSION_CONFLICT/);
  assert.match(service, /ASSIGNMENT_PUBLISH_BLOCKED/);
  assert.match(service, /ASSIGNMENT_IN_USE/);
  assert.match(service, /LESSON_ASSIGNMENT_INVALID/);
  assert.match(service, /REVIEW_ALREADY_INVALIDATED/);
  // Invalidation flips the flag columns; reviews are never hard-deleted.
  assert.match(service, /update\(submissionReview\)/);
  assert.doesNotMatch(service, /delete\(submissionReview\)/);
  // Queue status is derived from facts (spec §7), never persisted.
  assert.doesNotMatch(service, /grading_queue|submission_status/);
  assert.match(service, /NOT EXISTS \(SELECT 1 FROM \$\{submission\} s2/);
});

test('learner submission path records version facts without new state machines', async () => {
  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /assignmentVersionId: context\.publishedVersionId/);
  assert.match(
    service,
    /isLate: Boolean\(context\.dueAt && submittedAt > context\.dueAt\)/
  );
  assert.match(service, /ASSIGNMENT_VERSION_CHANGED/);
  assert.match(service, /SUBMISSION_ATTEMPT_LIMIT/);
  assert.match(service, /ASSIGNMENT_NOT_AVAILABLE/);
  assert.match(service, /assertFeedbackDoc/);
  assert.match(service, /feedbackDoc,/);
  // Review rows stay append-only in the submissions module.
  assert.doesNotMatch(service, /update\(submissionReview\)/);
});

test('assignment workflow error codes are registered with correct statuses', async () => {
  const resp = await read('src/lib/resp.ts');
  for (const entry of [
    'ASSIGNMENT_CONTENT_INVALID: 400',
    'ASSIGNMENT_ATTACHMENT_INVALID: 400',
    'ASSIGNMENT_SCHEDULE_INVALID: 400',
    'ASSIGNMENT_PUBLISH_BLOCKED: 409',
    'ASSIGNMENT_VERSION_NOT_FOUND: 404',
    'ASSIGNMENT_VERSION_CHANGED: 409',
    'ASSIGNMENT_NOT_AVAILABLE: 409',
    'SUBMISSION_ATTEMPT_LIMIT: 409',
    'LESSON_ASSIGNMENT_INVALID: 400',
    'REVIEW_NOT_FOUND: 404',
    'REVIEW_ALREADY_INVALIDATED: 409',
    'REVIEW_INVALIDATION_INVALID: 400',
  ]) {
    assert.match(resp, new RegExp(entry), entry);
  }
});

test('assignment http helpers follow the module error envelope pattern', async () => {
  const http = await read('src/modules/assignments/http.ts');
  assert.match(http, /assignmentAuditContext/);
  assert.match(http, /assignmentErrorResponse/);
  assert.match(http, /respErr/);
});
