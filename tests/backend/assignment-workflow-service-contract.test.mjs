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
const tableCell = (text, extra = {}) => ({
  type: 'tableCell',
  ...(Object.keys(extra).length ? { attrs: extra } : {}),
  content: [paragraph(text)],
});
const tableRow = (cells) => ({ type: 'tableRow', content: cells });
const table = (rows) => ({ type: 'table', content: rows });
const assetNode = (type, attrs) => ({ type, attrs });

test('assignment content policy enforces the extended Tiptap whitelist with tables and asset nodes', async () => {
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

  // Frozen spec §6: tables and inline asset nodes are part of the document.
  const withTableAndMedia = policy.assertAssignmentContentDoc(
    doc([
      paragraph('before'),
      table([
        tableRow([
          tableCell('h1', { colspan: 2, align: 'center' }),
          { type: 'tableHeader', content: [paragraph('head')] },
        ]),
        tableRow([tableCell('a'), tableCell('b')]),
      ]),
      assetNode('assetImage', {
        assetId: 'img-1',
        alt: '示意图',
        caption: '图 1',
        align: 'center',
        width: 720,
      }),
      assetNode('assetVideo', { assetId: 'vid-1', caption: '演示' }),
      assetNode('assetFile', {
        assetId: 'file-1',
        label: '实验数据.pdf',
        displayMode: 'pdf',
      }),
      paragraph('after'),
    ])
  );
  assert.equal(withTableAndMedia.type, 'doc');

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
  // Table structure violations.
  rejects(doc([table([paragraph('not a row')])]));
  rejects(doc([table([tableRow([paragraph('not a cell')])])]));
  rejects(doc([{ type: 'tableRow', content: [tableCell('orphan row')] }]));
  rejects(doc([table([])]));
  // Asset node attribute violations: no URLs, no object keys, no secrets.
  rejects(doc([assetNode('assetImage', { assetId: '', src: 'https://x' })]));
  rejects(
    doc([
      assetNode('assetVideo', {
        assetId: 'v',
        sourceKey: 'cos://bucket/key',
      }),
    ])
  );
  rejects(doc([assetNode('assetFile', { assetId: 'f', displayMode: 'html' })]));
  rejects(doc([assetNode('assetImage', { assetId: 'i', width: -1 })]));
  rejects(doc([assetNode('assetImage', { assetId: 'i', align: 'stretch' })]));

  // Feedback keeps the restricted toolbar: no media nodes, no tables.
  assert.throws(
    () => policy.assertFeedbackDoc(doc([paragraph('x', [{ type: 'strike' }])])),
    (error) => error.code === 'SUBMISSION_REVIEW_INVALID'
  );
  assert.throws(
    () =>
      policy.assertFeedbackDoc(
        doc([assetNode('assetImage', { assetId: 'i' })])
      ),
    (error) => error.code === 'SUBMISSION_REVIEW_INVALID'
  );
  policy.assertFeedbackDoc(doc([paragraph('ok', [{ type: 'bold' }])]));
});

test('one asset cannot be referenced through conflicting media node types', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');
  const conflicting = doc([
    paragraph('conflicting media'),
    assetNode('assetImage', { assetId: 'shared-asset' }),
    assetNode('assetVideo', { assetId: 'shared-asset' }),
  ]);

  assert.throws(
    () => policy.extractAssetReferences(conflicting),
    (error) => error?.code === 'ASSIGNMENT_CONTENT_INVALID'
  );
});

test('asset references are extracted in first-occurrence order and deduplicated', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');
  const input = doc([
    assetNode('assetImage', { assetId: 'img-1' }),
    assetNode('assetVideo', { assetId: 'vid-1' }),
    assetNode('assetFile', { assetId: 'file-1', displayMode: 'pdf' }),
    assetNode('assetImage', { assetId: 'img-1' }),
    table([
      tableRow([
        {
          type: 'tableCell',
          content: [assetNode('assetImage', { assetId: 'img-2' })],
        },
      ]),
    ]),
  ]);
  const refs = policy.extractAssetReferences(input);
  assert.deepEqual(
    refs.map((ref) => [ref.assetId, ref.nodeType]),
    [
      ['img-1', 'assetImage'],
      ['vid-1', 'assetVideo'],
      ['file-1', 'assetFile'],
      ['img-2', 'assetImage'],
    ]
  );
  assert.equal(policy.mediaKindForAssetNode('assetImage'), 'image');
  assert.equal(policy.mediaKindForAssetNode('assetVideo'), 'video');
  assert.equal(policy.mediaKindForAssetNode('assetFile'), 'attachment');
});

test('media reference matching, limits, and ownership fail closed', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');
  const ref = (assetId, nodeType) => ({ assetId, nodeType });
  const asset = (id, kind, sizeBytes, extra = {}) => ({
    id,
    kind,
    sizeBytes,
    status: 'ready',
    ownerUserId: null,
    createdBy: 'teacher-1',
    ...extra,
  });

  assert.throws(
    () =>
      policy.assertMediaRefsMatchAssets(
        [ref('a1', 'assetImage')],
        [asset('a1', 'video', 10)]
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
  assert.throws(
    () =>
      policy.assertMediaRefsMatchAssets(
        [ref('missing', 'assetImage')],
        [asset('a1', 'image', 10)]
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
  policy.assertMediaRefsMatchAssets(
    [ref('a1', 'assetImage'), ref('a2', 'assetFile')],
    [asset('a1', 'image', 10), asset('a2', 'attachment', 20)]
  );

  // Video limits: 5 max, 500MB each, 500MB total.
  const fiveVideos = Array.from({ length: 5 }, (_, i) =>
    ref(`v${i}`, 'assetVideo')
  );
  policy.assertMediaLimits(
    fiveVideos,
    fiveVideos.map((r, i) => asset(r.assetId, 'video', 100))
  );
  assert.throws(
    () =>
      policy.assertMediaLimits(
        [...fiveVideos, ref('v5', 'assetVideo')],
        [...fiveVideos, ref('v5', 'assetVideo')].map((r, i) =>
          asset(r.assetId, 'video', 10)
        )
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );
  assert.throws(
    () =>
      policy.assertMediaLimits(
        [ref('big', 'assetVideo')],
        [asset('big', 'video', 500 * 1024 * 1024 + 1)]
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );
  assert.throws(
    () =>
      policy.assertMediaLimits(
        [ref('a', 'assetVideo'), ref('b', 'assetVideo')],
        [
          asset('a', 'video', 300 * 1024 * 1024),
          asset('b', 'video', 300 * 1024 * 1024),
        ]
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );

  // Non-video limits: 5 max, 50MB each, 50MB total.
  const fiveNonVideo = Array.from({ length: 5 }, (_, i) =>
    ref(`n${i}`, 'assetImage')
  );
  policy.assertMediaLimits(
    fiveNonVideo,
    fiveNonVideo.map((r) => asset(r.assetId, 'image', 10))
  );
  assert.throws(
    () =>
      policy.assertMediaLimits(
        [...fiveNonVideo, ref('n5', 'assetFile')],
        [...fiveNonVideo, ref('n5', 'assetFile')].map((r) =>
          asset(r.assetId, 'attachment', 10)
        )
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );
  assert.throws(
    () =>
      policy.assertMediaLimits(
        [ref('big', 'assetImage')],
        [asset('big', 'image', 50 * 1024 * 1024 + 1)]
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );
  assert.throws(
    () =>
      policy.assertMediaLimits(
        [ref('a', 'assetFile'), ref('b', 'assetFile')],
        [
          asset('a', 'attachment', 40 * 1024 * 1024),
          asset('b', 'attachment', 40 * 1024 * 1024),
        ]
      ),
    (error) => error.code === 'ASSIGNMENT_MEDIA_LIMIT'
  );

  // Ownership and readiness.
  assert.throws(
    () =>
      policy.assertMediaReferences({
        refs: [ref('a1', 'assetImage')],
        assets: [asset('a1', 'image', 10, { ownerUserId: 'other' })],
        learnerOwnerId: 'learner-1',
      }),
    (error) => error.code === 'ASSIGNMENT_MEDIA_FORBIDDEN'
  );
  assert.throws(
    () =>
      policy.assertMediaReferences({
        refs: [ref('a1', 'assetImage')],
        assets: [
          asset('a1', 'image', 10, {
            ownerUserId: 'other',
            createdBy: 'other-teacher',
          }),
        ],
        actorId: 'teacher-1',
      }),
    (error) => error.code === 'ASSIGNMENT_MEDIA_FORBIDDEN'
  );
  assert.throws(
    () =>
      policy.assertMediaReferences({
        refs: [ref('a1', 'assetImage')],
        assets: [asset('a1', 'image', 10, { status: 'processing' })],
        actorId: 'teacher-1',
        requireReady: true,
      }),
    (error) => error.code === 'ASSIGNMENT_MEDIA_NOT_READY'
  );
  // Library asset (owner null) is referenceable by a publisher.
  policy.assertMediaReferences({
    refs: [ref('a1', 'assetImage')],
    assets: [asset('a1', 'image', 10)],
    actorId: 'teacher-1',
    requireReady: true,
  });

  // Mime whitelist: mp4/webm video; frozen non-video formats only.
  policy.assertMediaAssetMimeAllowed('video', 'video/mp4');
  policy.assertMediaAssetMimeAllowed('video', 'video/webm');
  policy.assertMediaAssetMimeAllowed('image', 'image/jpeg');
  policy.assertMediaAssetMimeAllowed('attachment', 'application/pdf');
  policy.assertMediaAssetMimeAllowed(
    'attachment',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  policy.assertMediaAssetMimeAllowed('attachment', 'text/csv');
  assert.throws(
    () => policy.assertMediaAssetMimeAllowed('video', 'video/avi'),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
  assert.throws(
    () => policy.assertMediaAssetMimeAllowed('attachment', 'application/zip'),
    (error) => error.code === 'ASSIGNMENT_MEDIA_INVALID'
  );
});

test('schedule and invalidation policies fail closed', async () => {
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
  assert.throws(
    () => policy.assertInvalidationReason('   '),
    (error) => error.code === 'REVIEW_INVALIDATION_INVALID'
  );
  assert.equal(
    policy.assertInvalidationReason(' 评分依据有误 '),
    '评分依据有误'
  );
});

test('doc serializers mirror legacy columns with escaped html and safe asset placeholders', async () => {
  const policy = await import('../../src/modules/assignments/policy.ts');
  const input = doc([
    paragraph('<b>Hi</b>', [{ type: 'bold' }]),
    paragraph('link', [{ type: 'link', attrs: { href: 'https://a.example' } }]),
    table([
      tableRow([
        tableCell('cell'),
        { type: 'tableHeader', content: [paragraph('head')] },
      ]),
    ]),
    { type: 'assetVideo', attrs: { assetId: 'vid-1', caption: '演示' } },
  ]);
  assert.equal(policy.serializeDocToText(input).includes('<b>Hi</b>'), true);
  const html = policy.serializeDocToHtml(input);
  assert.match(html, /<p><strong>&lt;b&gt;Hi&lt;\/b&gt;<\/strong><\/p>/);
  assert.match(html, /<a href="https:\/\/a\.example">link<\/a>/);
  assert.match(
    html,
    /<table><tbody><tr><td><p>cell<\/p><\/td><th><p>head<\/p><\/th><\/tr><\/tbody><\/table>/
  );
  // Asset nodes never leak URLs or object keys into the legacy projection.
  assert.match(html, /data-asset-type="video" data-asset-id="vid-1"/);
  assert.doesNotMatch(html, /vid-1\.mp4|cos:|https:\/\/[^"<]*vid-1/);
  assert.doesNotMatch(html, /<b>Hi<\/b>/);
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
  // Frozen spec §6: server extracts media refs from content_doc on save.
  assert.match(service, /extractAssetReferences\(contentDoc\)/);
  assert.match(service, /assertMediaReferences\(/);
  assert.match(service, /mediaKindForAssetNode\(ref\.nodeType\)/);
  // Invalidation flips the flag columns; reviews are never hard-deleted.
  assert.match(service, /update\(submissionReview\)/);
  assert.doesNotMatch(service, /delete\(submissionReview\)/);
  // Queue status is derived from facts (spec §16), never persisted.
  assert.doesNotMatch(service, /grading_queue|submission_status/);
  assert.match(service, /NOT EXISTS \(SELECT 1 FROM \$\{submission\} s2/);
});

test('assignment versions validate upload scope and pending lifetime on update, publish, and restore', async () => {
  const service = await read('src/modules/assignments/service.ts');
  assert.match(service, /mediaUploadSession/);
  assert.match(service, /mediaUploadSession\.scopeId/);
  assert.match(service, /assignmentVersionAttachment\.assetId/);
  assert.match(service, /asset\.pendingExpiresAt/);

  for (const marker of [
    'export async function updateAssignment',
    'export async function publishAssignment',
    'export async function restoreAssignmentVersion',
  ]) {
    const start = service.indexOf(marker);
    assert.ok(start >= 0, marker);
    const nextExport = service.indexOf('\nexport async function ', start + 1);
    const section = service.slice(
      start,
      nextExport < 0 ? undefined : nextExport
    );
    assert.match(section, /assertAssignmentMediaScope\(/, marker);
  }
});

test('assignment workflow error codes are registered with correct statuses', async () => {
  const resp = await read('src/lib/resp.ts');
  for (const entry of [
    'ASSIGNMENT_CONTENT_INVALID: 400',
    'ASSIGNMENT_MEDIA_INVALID: 400',
    'ASSIGNMENT_MEDIA_LIMIT: 400',
    'ASSIGNMENT_MEDIA_NOT_READY: 409',
    'ASSIGNMENT_MEDIA_FORBIDDEN: 403',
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

test('unified grading queue reuses the dashboard derived condition with scopes', async () => {
  const service = await read('src/modules/assignments/service.ts');
  assert.match(service, /export async function listGradingQueue/);
  assert.match(service, /courseIds: string\[\]/);
  assert.match(service, /isAdmin: boolean/);
  // Teacher scope: empty course list yields no rows; otherwise IN list.
  assert.match(service, /inArray\(assignment\.courseId, input\.courseIds\)/);
  assert.match(service, /sql`1 = 0`/);
  // Same pending derivation as the dashboard count: latest AND no active review.
  assert.match(service, /NOT EXISTS \(SELECT 1 FROM \$\{submission\} s2/);
  assert.match(service, /sr\.invalidated_at IS NULL/);
  assert.match(service, /orderBy\(/);
  const dashboard = await read('src/modules/dashboard/service.ts');
  assert.match(dashboard, /export async function getManagedCourseIds/);
  const route = await read('src/routes/api/admin/grading.ts');
  assert.match(
    route,
    /requireAnyPermission\(request, \['submissions\.read'\]\)/
  );
  assert.match(route, /getManagedCourseIds\(current\.user\.id, isAdmin\)/);
  assert.match(route, /status = search\.get\('status'\)/);
  assert.match(route, /courseId = search\.get\('courseId'\)/);
  assert.match(service, /courseId\?: string/);
  assert.match(service, /eq\(course\.id, input\.options\.courseId\)/);
});
