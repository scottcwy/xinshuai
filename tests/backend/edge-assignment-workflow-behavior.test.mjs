import assert from 'node:assert/strict';
import test from 'node:test';

import { ensureAssignmentFixture } from './edge-assignment-fixture.mjs';
import { api, skipIfNoServer } from './edge-shared.mjs';

const doc = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

async function publishedVersionId(assignmentId, learnerCookie) {
  const summary = await api(`/api/me/assignments/${assignmentId}`, {
    cookie: learnerCookie,
  });
  assert.equal(summary.status, 200, summary.text);
  return summary.json.data.assignment.versionId;
}

test('learner submission: content_doc accepted, version conflict 409, legacy attachments rejected', async (t) => {
  if (skipIfNoServer(t)) return;
  const fixture = await ensureAssignmentFixture();
  const { assignmentAId, learnerCookie } = fixture;
  const versionId = await publishedVersionId(assignmentAId, learnerCookie);

  const created = await api(
    `/api/me/assignments/${assignmentAId}/submissions`,
    {
      method: 'POST',
      cookie: learnerCookie,
      body: JSON.stringify({
        contentDoc: doc('真实环境提交'),
        documentSchemaVersion: 1,
        expectedAssignmentVersionId: versionId,
      }),
    }
  );
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.data.contentDoc.type, 'doc');

  const conflict = await api(
    `/api/me/assignments/${assignmentAId}/submissions`,
    {
      method: 'POST',
      cookie: learnerCookie,
      body: JSON.stringify({
        contentDoc: doc('版本冲突'),
        expectedAssignmentVersionId: 'not-the-current-version',
      }),
    }
  );
  assert.equal(conflict.status, 409, conflict.text);
  assert.equal(conflict.json.code, 'ASSIGNMENT_VERSION_CHANGED');

  const legacy = await api(`/api/me/assignments/${assignmentAId}/submissions`, {
    method: 'POST',
    cookie: learnerCookie,
    body: JSON.stringify({
      contentDoc: doc('旧客户端'),
      attachmentAssetIds: ['legacy-asset'],
      expectedAssignmentVersionId: versionId,
    }),
  });
  assert.equal(legacy.status, 400, legacy.text);
  assert.equal(legacy.json.code, 'SUBMISSION_ATTACHMENT_INVALID');
});

test('grading queue derives statuses and enforces course filters with admin/teacher scopes', async (t) => {
  if (skipIfNoServer(t)) return;
  const fixture = await ensureAssignmentFixture();
  const {
    courseAId,
    courseBId,
    assignmentBId,
    adminCookie,
    teacherACookie,
    learnerCookie,
  } = fixture;

  const b = await api(`/api/me/assignments/${assignmentBId}/submissions`, {
    method: 'POST',
    cookie: learnerCookie,
    body: JSON.stringify({
      contentDoc: doc('课程 B 提交'),
      expectedAssignmentVersionId: await publishedVersionId(
        assignmentBId,
        learnerCookie
      ),
    }),
  });
  assert.equal(b.status, 201, b.text);
  const courseBSubmissionId = b.json.data.id;

  const adminPending = await api(
    '/api/admin/grading?status=pending&page=1&pageSize=50',
    { cookie: adminCookie }
  );
  assert.equal(adminPending.status, 200, adminPending.text);
  const adminIds = adminPending.json.data.items.map((item) => item.id);
  assert.ok(
    adminIds.includes(courseBSubmissionId),
    'admin must see course B submission'
  );

  const teacherPending = await api(
    '/api/admin/grading?status=pending&page=1&pageSize=50',
    { cookie: teacherACookie }
  );
  assert.equal(teacherPending.status, 200, teacherPending.text);
  const teacherIds = teacherPending.json.data.items.map((item) => item.id);
  assert.ok(
    !teacherIds.includes(courseBSubmissionId),
    'teacher A must not see course B submission'
  );

  const adminCourseB = await api(
    `/api/admin/grading?status=pending&courseId=${encodeURIComponent(courseBId)}&page=1&pageSize=50`,
    { cookie: adminCookie }
  );
  assert.equal(adminCourseB.status, 200, adminCourseB.text);
  assert.ok(
    adminCourseB.json.data.items.some(
      (item) => item.id === courseBSubmissionId
    ),
    'admin course filter must include course B submission'
  );

  const teacherCourseB = await api(
    `/api/admin/grading?status=pending&courseId=${encodeURIComponent(courseBId)}&page=1&pageSize=50`,
    { cookie: teacherACookie }
  );
  assert.equal(teacherCourseB.status, 200, teacherCourseB.text);
  assert.equal(
    teacherCourseB.json.data.total,
    0,
    'teacher course filter must remain inside course_teacher scope'
  );

  const teacherDashboard = await api('/api/admin/dashboard/overview', {
    cookie: teacherACookie,
  });
  assert.equal(teacherDashboard.status, 200, teacherDashboard.text);
  assert.equal(
    teacherDashboard.json.data.courses.total,
    1,
    'teacher dashboard must count only the bound course'
  );
  assert.equal(
    teacherDashboard.json.data.learners.total,
    1,
    'teacher dashboard learner SQL must use c.id for lesson facts'
  );

  const forbidden = await api(`/api/admin/submissions/${courseBSubmissionId}`, {
    cookie: teacherACookie,
  });
  assert.equal(forbidden.status, 403);

  const review = await api(
    `/api/admin/submissions/${courseBSubmissionId}/reviews`,
    {
      method: 'POST',
      cookie: adminCookie,
      body: JSON.stringify({
        grade: 88,
        feedbackDoc: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: '很好' }] },
          ],
        },
      }),
    }
  );
  assert.equal(review.status, 201, review.text);

  const pendingAfter = await api(
    '/api/admin/grading?status=pending&page=1&pageSize=50',
    { cookie: adminCookie }
  );
  assert.ok(
    !pendingAfter.json.data.items.some(
      (item) => item.id === courseBSubmissionId
    ),
    'reviewed submission must leave pending'
  );
  const reviewed = await api(
    '/api/admin/grading?status=reviewed&page=1&pageSize=50',
    { cookie: adminCookie }
  );
  assert.ok(
    reviewed.json.data.items.some((item) => item.id === courseBSubmissionId),
    'reviewed submission must appear under reviewed'
  );

  // Teacher A may read the course A submission detail (course-scoped).
  const adminAll = await api(
    '/api/admin/grading?status=pending&page=1&pageSize=50',
    { cookie: adminCookie }
  );
  const courseARow = adminAll.json.data.items.find(
    (item) => item.courseId === courseAId
  );
  assert.ok(
    courseARow,
    'admin pending queue should contain course A submission'
  );
  const detail = await api(`/api/admin/submissions/${courseARow.id}`, {
    cookie: teacherACookie,
  });
  assert.equal(detail.status, 200, detail.text);
  assert.equal(detail.json.data.assignmentId, courseARow.assignmentId);
});

test('video authorization fails closed without COS config and rejects bad formats', async (t) => {
  if (skipIfNoServer(t)) return;
  const fixture = await ensureAssignmentFixture();
  const { courseAId, assignmentAId, teacherACookie } = fixture;
  const base = `/api/admin/courses/${courseAId}/assignments/${assignmentAId}/media/video`;

  const missing = await api(`${base}/authorize`, {
    method: 'POST',
    cookie: teacherACookie,
    body: JSON.stringify({
      filename: 'demo.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 100,
    }),
  });
  assert.equal(missing.status, 503, missing.text);
  assert.equal(missing.json.code, 'COS_STS_UNAVAILABLE');

  const bad = await api(`${base}/authorize`, {
    method: 'POST',
    cookie: teacherACookie,
    body: JSON.stringify({
      filename: 'demo.avi',
      mimeType: 'video/avi',
      sizeBytes: 100,
    }),
  });
  assert.equal(bad.status, 400, bad.text);
  assert.equal(bad.json.code, 'ASSIGNMENT_MEDIA_INVALID');
});
