import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildLearnerCallbackUrl,
  buildSignInHref,
  flattenCourseLessons,
  formatUnlockHint,
  getCourseRequestPlan,
  mergeLessonProgress,
  shouldRenewPlaybackToken,
  shouldScheduleProgressSave,
  validateSubmissionFiles,
  type CourseChapter,
} from '../src/lib/learner-academy';
import * as learnerAcademy from '../src/lib/learner-academy';

type ProgressSave = (
  position: number,
  options?: { keepalive?: boolean }
) => Promise<void>;
type ProgressQueue = {
  isPending: boolean;
  enqueue: (
    position: number,
    options?: { keepalive?: boolean }
  ) => Promise<void>;
};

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
  it('does not schedule the first media event as an immediate periodic save', () => {
    assert.equal(
      shouldScheduleProgressSave({
        lastSavedAt: null,
        now: 20_000,
        saving: false,
        intervalMs: 12_000,
      }),
      false
    );
    assert.equal(
      shouldScheduleProgressSave({
        lastSavedAt: 8_001,
        now: 20_000,
        saving: false,
        intervalMs: 12_000,
      }),
      false
    );
  });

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

  it('serializes playback, pause, and keepalive writes without dropping a seek', async () => {
    const createQueue = (learnerAcademy as Record<string, unknown>)
      .createProgressSaveQueue as (save: ProgressSave) => ProgressQueue;
    assert.equal(typeof createQueue, 'function');

    const writes: Array<{
      position: number;
      keepalive: boolean;
    }> = [];
    let active = 0;
    let maxActive = 0;
    let releaseCurrent: (() => void) | null = null;
    let resolveStarted: (() => void) | null = null;

    const queue = createQueue(async (position, options) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      writes.push({ position, keepalive: options?.keepalive === true });
      resolveStarted?.();
      resolveStarted = null;
      await new Promise<void>((resolve) => {
        releaseCurrent = resolve;
      });
      active -= 1;
    });

    const waitForStart = () =>
      new Promise<void>((resolve) => {
        resolveStarted = resolve;
      });
    const release = () => {
      const current = releaseCurrent;
      releaseCurrent = null;
      current?.();
    };

    const playback = queue.enqueue(20);
    await waitForStart();
    const pause = queue.enqueue(21);
    const pagehide = queue.enqueue(600, { keepalive: true });

    assert.deepEqual(writes, [{ position: 20, keepalive: false }]);
    assert.equal(queue.isPending, true);
    assert.equal(maxActive, 1);

    release();
    await playback;
    await Promise.resolve();
    assert.deepEqual(writes, [
      { position: 20, keepalive: false },
      { position: 21, keepalive: false },
    ]);
    release();
    await pause;
    await Promise.resolve();
    assert.deepEqual(writes, [
      { position: 20, keepalive: false },
      { position: 21, keepalive: false },
      { position: 600, keepalive: true },
    ]);
    release();
    await pagehide;

    assert.equal(queue.isPending, false);
    assert.equal(maxActive, 1);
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
      unlockDay: 1,
      unlockAt: null,
      unlockState: 'unlocked' as const,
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
      unlockDay: 1,
      unlockAt: null,
      unlockState: 'unlocked' as const,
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

  it('flattens locked chapters as non-clickable, title-only lessons', () => {
    const lockedChapters: CourseChapter[] = [
      {
        id: 'chapter-locked',
        title: 'Locked chapter',
        sortOrder: 1,
        unlockDay: 3,
        unlockAt: '2026-08-05T16:00:00.000Z',
        unlockState: 'locked',
        lessons: [{ id: 'lesson-locked', title: 'Hidden lesson' }],
      },
    ];
    const lessons = flattenCourseLessons(lockedChapters);
    assert.equal(lessons.length, 1);
    assert.equal(lessons[0]?.chapterUnlockState, 'locked');
    assert.equal(lessons[0]?.assignmentIds?.length ?? 0, 0);
    assert.equal(lessons[0]?.isRequired, false);
    assert.equal(
      formatUnlockHint(lockedChapters[0]),
      '第 3 天 · 预计 2026/08/06 00:00 解锁 · 尚未解锁'
    );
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

  it('accepts documents and rejects unsupported attachment types', () => {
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

  it('accepts MP4 and WebM video submissions', () => {
    assert.equal(
      validateSubmissionFiles([
        { name: 'demo.mp4', size: 12, type: 'video/mp4' },
        { name: 'demo.webm', size: 12, type: 'video/webm' },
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
