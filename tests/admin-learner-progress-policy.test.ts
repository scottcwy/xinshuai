import assert from 'node:assert/strict';
import test from 'node:test';

import {
  deriveLearnerProgressStatus,
  parseAdminProgressFilters,
} from '../src/modules/progress/policy';

test('learner progress status uses pending review before completion', () => {
  assert.equal(
    deriveLearnerProgressStatus({
      pendingAssignments: 1,
      hasActivity: true,
      requiredLessons: 3,
      completedRequiredLessons: 3,
    }),
    'review_pending'
  );
  assert.equal(
    deriveLearnerProgressStatus({
      pendingAssignments: 0,
      hasActivity: false,
      requiredLessons: 3,
      completedRequiredLessons: 0,
    }),
    'not_started'
  );
  assert.equal(
    deriveLearnerProgressStatus({
      pendingAssignments: 0,
      hasActivity: true,
      requiredLessons: 3,
      completedRequiredLessons: 3,
    }),
    'completed'
  );
  assert.equal(
    deriveLearnerProgressStatus({
      pendingAssignments: 0,
      hasActivity: true,
      requiredLessons: 3,
      completedRequiredLessons: 2,
    }),
    'learning'
  );
});

test('learner progress filters reject ambiguous or unbounded input', () => {
  assert.deepEqual(
    parseAdminProgressFilters(
      new URLSearchParams({
        courseId: ' course-1 ',
        search: ' 学员 ',
        status: 'review_pending',
      })
    ),
    { courseId: 'course-1', search: '学员', status: 'review_pending' }
  );
  assert.throws(
    () => parseAdminProgressFilters(new URLSearchParams()),
    (error: any) => error.code === 'PROGRESS_INVALID'
  );
  assert.throws(
    () =>
      parseAdminProgressFilters(
        new URLSearchParams({ courseId: 'course-1', status: 'unknown' })
      ),
    (error: any) => error.code === 'PROGRESS_INVALID'
  );
});
