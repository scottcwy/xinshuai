import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildLearnerCallbackUrl,
  buildSignInHref,
  flattenCourseLessons,
  getCourseRequestPlan,
  mergeLessonProgress,
  shouldRenewPlaybackToken,
  validateSubmissionFiles,
} from '../src/lib/learner-academy';
import * as learnerAcademy from '../src/lib/learner-academy';

describe('learner callback URL', () => {
  it('preserves pathname, search, and hash in the sign-in return URL', () => {
    const callbackUrl = buildLearnerCallbackUrl(
      '/learn/courses/course-1/lessons/lesson-2',
      '?panel=assignment',
      '#submission-history'
    );

    assert.equal(
      callbackUrl,
      '/learn/courses/course-1/lessons/lesson-2?panel=assignment#submission-history'
    );
    assert.equal(
      buildSignInHref(callbackUrl),
      '/sign-in?callbackUrl=%2Flearn%2Fcourses%2Fcourse-1%2Flessons%2Flesson-2%3Fpanel%3Dassignment%23submission-history'
    );
  });
});

describe('playback progress scheduling', () => {
  it('does not start another periodic save while one is in flight', () => {
    const shouldSchedule = (learnerAcademy as Record<string, unknown>)
      .shouldScheduleProgressSave;

    assert.equal(typeof shouldSchedule, 'function');
    assert.equal(
      (shouldSchedule as (input: unknown) => boolean)({
        lastSavedAt: 0,
        now: 20_000,
        saving: true,
        intervalMs: 12_000,
      }),
      false
    );
  });

  it('renews native HLS only for a network media error', () => {
    const shouldRenew = (learnerAcademy as Record<string, unknown>)
      .shouldRenewNativePlayback;

    assert.equal(typeof shouldRenew, 'function');
    const renew = shouldRenew as (
      renewalCount: number,
      mediaErrorCode?: number
    ) => boolean;
    assert.equal(renew(0, 2), true);
    assert.equal(renew(0, 3), false);
    assert.equal(renew(1, 2), false);
  });

  it('does not send the same keepalive position twice', () => {
    const shouldFlush = (learnerAcademy as Record<string, unknown>)
      .shouldFlushKeepalivePosition;

    assert.equal(typeof shouldFlush, 'function');
    const flush = shouldFlush as (
      lastPosition: number | null,
      nextPosition: number
    ) => boolean;
    assert.equal(flush(null, 42), true);
    assert.equal(flush(42, 42), false);
    assert.equal(flush(42, 43), true);
  });
});

describe('course access request plans', () => {
  it('never requests protected structure for historical courses', () => {
    assert.deepEqual(
      getCourseRequestPlan({
        accessPolicy: 'restricted',
        accessState: 'historical',
      }),
      {
        structure: 'public',
        progress: true,
        grants: false,
        playback: false,
        submissions: 'history-only',
      }
    );
  });

  it('uses protected structure for available restricted courses', () => {
    assert.deepEqual(
      getCourseRequestPlan({
        accessPolicy: 'restricted',
        accessState: 'available',
      }),
      {
        structure: 'learner',
        progress: true,
        grants: true,
        playback: true,
        submissions: 'read-write',
      }
    );
  });
});

describe('course lesson progress', () => {
  const chapters = [
    {
      id: 'chapter-b',
      title: 'Second chapter',
      sortOrder: 20,
      lessons: [
        {
          id: 'lesson-b',
          title: 'Second lesson',
          sortOrder: 20,
          isRequired: false,
          assignmentId: null,
          assignmentIds: [],
        },
      ],
    },
    {
      id: 'chapter-a',
      title: 'First chapter',
      sortOrder: 10,
      lessons: [
        {
          id: 'lesson-a',
          title: 'First lesson',
          sortOrder: 10,
          isRequired: true,
          assignmentId: 'assignment-a',
          assignmentIds: ['assignment-a'],
        },
      ],
    },
  ];

  it('sorts chapters and lessons without inventing locked states', () => {
    const lessons = flattenCourseLessons(chapters);
    assert.deepEqual(
      lessons.map((lesson) => lesson.id),
      ['lesson-a', 'lesson-b']
    );
    assert.equal(lessons[0]?.previousLessonId, null);
    assert.equal(lessons[0]?.nextLessonId, 'lesson-b');
    assert.equal(lessons[1]?.previousLessonId, 'lesson-a');
  });

  it('merges sparse server progress and preserves explicit completion', () => {
    const lessons = mergeLessonProgress(flattenCourseLessons(chapters), [
      {
        lessonId: 'lesson-a',
        completed: true,
        completedAt: '2026-07-21T00:00:00.000Z',
        positionSeconds: 93,
        durationSeconds: 600,
        lastActivityAt: '2026-07-21T00:00:00.000Z',
        updatedAt: '2026-07-21T00:00:00.000Z',
      },
    ]);

    assert.equal(lessons[0]?.state, 'completed');
    assert.equal(lessons[0]?.positionSeconds, 93);
    assert.equal(lessons[1]?.state, 'not-started');
    assert.equal(lessons[1]?.positionSeconds, 0);
  });
});

describe('submission attachment feedback', () => {
  it('rejects more than five files', () => {
    const files = Array.from({ length: 6 }, (_, index) => ({
      name: `${index}.pdf`,
      size: 1,
      type: 'application/pdf',
    }));
    assert.equal(validateSubmissionFiles(files)?.code, 'too-many');
  });

  it('rejects a file over 50 MB and a batch over 200 MB', () => {
    assert.equal(
      validateSubmissionFiles([
        {
          name: 'large.pdf',
          size: 50 * 1024 * 1024 + 1,
          type: 'application/pdf',
        },
      ])?.code,
      'file-too-large'
    );

    assert.equal(
      validateSubmissionFiles(
        Array.from({ length: 5 }, (_, index) => ({
          name: `${index}.pdf`,
          size: 41 * 1024 * 1024,
          type: 'application/pdf',
        }))
      )?.code,
      'total-too-large'
    );
  });

  it('accepts only the frozen attachment MIME allowlist', () => {
    assert.equal(
      validateSubmissionFiles([
        { name: 'script.txt', size: 12, type: 'text/plain' },
      ])?.code,
      'type-not-allowed'
    );
    assert.equal(
      validateSubmissionFiles([
        { name: 'board.webp', size: 12, type: 'image/webp' },
        { name: 'brief.pdf', size: 12, type: 'application/pdf' },
      ]),
      null
    );
  });
});

describe('playback token renewal', () => {
  it('renews only once for frozen token failures', () => {
    assert.equal(
      shouldRenewPlaybackToken(0, {
        status: 400,
        code: 'PLAYBACK_TOKEN_INVALID',
      }),
      true
    );
    assert.equal(shouldRenewPlaybackToken(0, { status: 403 }), true);
    assert.equal(
      shouldRenewPlaybackToken(1, {
        status: 400,
        code: 'PLAYBACK_TOKEN_INVALID',
      }),
      false
    );
    assert.equal(shouldRenewPlaybackToken(0, { status: 500 }), false);
  });
});
