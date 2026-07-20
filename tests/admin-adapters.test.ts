import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterAdminAssignmentOptionsByCourse,
  mergeAdminAssignmentOptions,
  normalizeAdminAssignmentOption,
  normalizeAdminCourse,
  normalizeAdminSubmission,
  normalizeAdminSubmissionReview,
} from '../src/routes/admin/-course-types';

test('normalizes grading resources from the backend camelCase shape', () => {
  assert.deepEqual(
    normalizeAdminAssignmentOption({
      id: 'assignment-1',
      name: '第一份作业',
      courseId: 'course-1',
    }),
    {
      id: 'assignment-1',
      name: '第一份作业',
      courseId: null,
      courseTitle: null,
    }
  );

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
      attachments: [],
    }
  );
});

test('normalizes grading resources from snake_case field aliases', () => {
  assert.deepEqual(
    normalizeAdminAssignmentOption({
      id: 'assignment-2',
      name: '第二份作业',
      course_id: 'course-2',
      course_title: '课程二',
    }),
    {
      id: 'assignment-2',
      name: '第二份作业',
      courseId: null,
      courseTitle: null,
    }
  );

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
      attachments: [],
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
      created_at: '2026-07-19T10:00:00.000Z',
      invalidated_at: null,
    }),
    {
      id: 'review-1',
      submissionId: 'submission-2',
      reviewerId: 'teacher-1',
      reviewerName: '王老师',
      grade: 88,
      feedback: '继续保持',
      createdAt: '2026-07-19T10:00:00.000Z',
      invalidatedAt: null,
    }
  );
});

test('normalizers fail closed to stable empty values for malformed optional data', () => {
  assert.deepEqual(normalizeAdminSubmission(null), {
    id: '',
    assignmentId: '',
    userId: '',
    userName: null,
    userEmail: null,
    attemptNo: 0,
    submittedAt: '',
    contentHtml: '',
    attachments: [],
  });

  assert.deepEqual(normalizeAdminSubmissionReview({ grade: '88' }), {
    id: '',
    submissionId: '',
    reviewerId: '',
    reviewerName: null,
    grade: null,
    feedback: '',
    createdAt: '',
    invalidatedAt: null,
  });
});

test('assignment options derive course context from loaded course structures', () => {
  const assignments = [
    normalizeAdminAssignmentOption({
      id: 'assignment-1',
      name: '第一份作业',
    }),
    normalizeAdminAssignmentOption({
      id: 'assignment-2',
      name: '第二份作业',
      courseId: 'untrusted-course-id',
      courseTitle: '不应覆盖课程结构',
    }),
    normalizeAdminAssignmentOption({
      id: 'assignment-3',
      name: '未关联作业',
    }),
  ];
  const courses = [
    normalizeAdminCourse({
      id: 'course-1',
      title: '第一门课程',
      chapters: [
        {
          id: 'chapter-1',
          lessons: [{ id: 'lesson-1', assignmentId: 'assignment-1' }],
        },
      ],
    }),
    normalizeAdminCourse({
      id: 'course-2',
      title: '第二门课程',
      chapters: [
        {
          id: 'chapter-2',
          lessons: [{ id: 'lesson-2', assignmentId: 'assignment-2' }],
        },
      ],
    }),
  ];

  assert.deepEqual(mergeAdminAssignmentOptions(assignments, courses), [
    {
      id: 'assignment-1',
      name: '第一份作业',
      courseId: 'course-1',
      courseTitle: '第一门课程',
    },
    {
      id: 'assignment-2',
      name: '第二份作业',
      courseId: 'course-2',
      courseTitle: '第二门课程',
    },
    {
      id: 'assignment-3',
      name: '未关联作业',
      courseId: null,
      courseTitle: null,
    },
  ]);
});

test('assignment options can be filtered by authorized course structure', () => {
  const assignments = [
    normalizeAdminAssignmentOption({ id: 'assignment-1', name: '作业一' }),
    normalizeAdminAssignmentOption({ id: 'assignment-2', name: '作业二' }),
    normalizeAdminAssignmentOption({ id: 'assignment-3', name: '未关联作业' }),
  ];
  const courses = [
    normalizeAdminCourse({
      id: 'course-1',
      title: '课程一',
      chapters: [
        {
          id: 'chapter-1',
          lessons: [
            { id: 'lesson-1', assignmentId: 'assignment-1' },
            { id: 'lesson-2', assignmentId: 'assignment-2' },
          ],
        },
      ],
    }),
    normalizeAdminCourse({
      id: 'course-2',
      title: '课程二',
      chapters: [
        {
          id: 'chapter-2',
          lessons: [{ id: 'lesson-3', assignmentId: 'assignment-2' }],
        },
      ],
    }),
  ];

  assert.deepEqual(
    filterAdminAssignmentOptionsByCourse(assignments, courses, 'course-1'),
    [assignments[0], assignments[1]]
  );
  assert.deepEqual(
    filterAdminAssignmentOptionsByCourse(assignments, courses, 'course-2'),
    [assignments[1]]
  );
  assert.deepEqual(
    filterAdminAssignmentOptionsByCourse(assignments, courses, null),
    assignments
  );
});
