import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeAdminCourseAssignment,
  normalizeAdminSubmission,
  normalizeAdminSubmissionReview,
} from '../src/routes/admin/-course-types';

test('normalizes grading resources from the backend camelCase shape', () => {
  assert.deepEqual(
    normalizeAdminSubmission({
      id: 'submission-1',
      assignmentId: 'assignment-1',
      userId: 'user-1',
      userName: '张三',
      userEmail: 'zhang@example.com',
      attemptNo: 2,
      submittedAt: '2026-07-19T08:00:00.000Z',
      contentHtml: '<p>答案</p>',
      attachments: [],
      isLate: true,
      status: 'pending',
    }),
    {
      id: 'submission-1',
      assignmentId: 'assignment-1',
      userId: 'user-1',
      userName: '张三',
      userEmail: 'zhang@example.com',
      attemptNo: 2,
      submittedAt: '2026-07-19T08:00:00.000Z',
      contentHtml: '<p>答案</p>',
      contentDoc: null,
      documentSchemaVersion: null,
      assignmentVersionId: null,
      courseId: null,
      attachments: [],
      isLate: true,
      status: 'pending',
    }
  );
});

test('normalizes grading resources from snake_case field aliases', () => {
  assert.deepEqual(
    normalizeAdminSubmission({
      id: 'submission-2',
      assignment_id: 'assignment-2',
      user_id: 'user-2',
      user_name: '李四',
      user_email: 'li@example.com',
      attempt_no: 1,
      submitted_at: '2026-07-19T09:00:00.000Z',
      content_html: '<p>提交</p>',
      is_late: false,
      status: 'reviewed',
    }),
    {
      id: 'submission-2',
      assignmentId: 'assignment-2',
      userId: 'user-2',
      userName: '李四',
      userEmail: 'li@example.com',
      attemptNo: 1,
      submittedAt: '2026-07-19T09:00:00.000Z',
      contentHtml: '<p>提交</p>',
      contentDoc: null,
      documentSchemaVersion: null,
      assignmentVersionId: null,
      courseId: null,
      attachments: [],
      isLate: false,
      status: 'reviewed',
    }
  );

  assert.deepEqual(
    normalizeAdminSubmissionReview({
      id: 'review-1',
      submission_id: 'submission-2',
      reviewer_id: 'teacher-1',
      reviewer_name: '王老师',
      grade: 88,
      feedback: '继续保持',
      feedback_doc: { type: 'doc', content: [] },
      created_at: '2026-07-19T10:00:00.000Z',
      invalidated_at: '2026-07-20T10:00:00.000Z',
      invalidated_by: 'admin-1',
      invalidation_reason: '评分录入错误',
    }),
    {
      id: 'review-1',
      submissionId: 'submission-2',
      reviewerId: 'teacher-1',
      reviewerName: '王老师',
      grade: 88,
      feedback: '继续保持',
      feedbackDoc: { type: 'doc', content: [] },
      createdAt: '2026-07-19T10:00:00.000Z',
      invalidatedAt: '2026-07-20T10:00:00.000Z',
      invalidatedBy: 'admin-1',
      invalidationReason: '评分录入错误',
    }
  );
});

test('normalizers fail closed to stable empty values for malformed optional data', () => {
  assert.deepEqual(normalizeAdminSubmission(null), {
    id: '',
    assignmentId: '',
    assignmentVersionId: null,
    courseId: null,
    userId: '',
    userName: null,
    userEmail: null,
    attemptNo: 0,
    submittedAt: '',
    contentHtml: '',
    contentDoc: null,
    documentSchemaVersion: null,
    attachments: [],
    isLate: false,
    status: null,
  });

  // Unknown derived status values fail closed to null.
  assert.equal(
    normalizeAdminSubmission({ id: 's', status: 'weird' }).status,
    null
  );

  assert.deepEqual(normalizeAdminSubmissionReview({ grade: '88' }), {
    id: '',
    submissionId: '',
    reviewerId: '',
    reviewerName: null,
    grade: null,
    feedback: '',
    feedbackDoc: null,
    createdAt: '',
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReason: null,
  });
});

test('course-scoped assignment adapter derives publish state defensively', () => {
  assert.deepEqual(
    normalizeAdminCourseAssignment({
      id: 'assignment-1',
      course_id: 'course-1',
      name: '第一份作业',
      current_version_id: 'version-2',
      current_version_no: 2,
      published_version_id: 'version-1',
      available_from: null,
      due_at: '2026-08-01T00:00:00.000Z',
      max_attempts: 3,
      lesson_count: 2,
      created_at: '2026-07-01T00:00:00.000Z',
      updated_at: '2026-07-19T00:00:00.000Z',
    }),
    {
      id: 'assignment-1',
      courseId: 'course-1',
      name: '第一份作业',
      currentVersionId: 'version-2',
      currentVersionNo: 2,
      publishedVersionId: 'version-1',
      isPublished: true,
      hasUnpublishedChanges: true,
      availableFrom: null,
      dueAt: '2026-08-01T00:00:00.000Z',
      maxAttempts: 3,
      lessonCount: 2,
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-19T00:00:00.000Z',
    }
  );

  const draft = normalizeAdminCourseAssignment({
    id: 'assignment-2',
    courseId: 'course-1',
    name: '草稿作业',
    currentVersionId: 'version-1',
  });
  assert.equal(draft.isPublished, false);
  assert.equal(draft.hasUnpublishedChanges, true);
});
