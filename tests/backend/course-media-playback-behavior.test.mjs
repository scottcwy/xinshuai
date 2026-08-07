/**
 * Course media association, publish gating, playback authorization and
 * learning-page manifest loading contract (frozen spec §12).
 *
 * DB-backed tests run inside the backend harness (fresh PostgreSQL per file,
 * MEDIA_PLAYBACK_SECRET from the Compose environment). Storage-dependent
 * success paths are covered at unit level with injected object stores; the
 * DB tests prove that ready assets pass every server-side check and only
 * stop at the storage boundary, while processing/failed/manifest-missing
 * assets and revoked/expired permissions fail deterministically.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { before, describe } from 'node:test';

const { eq, sql } = await import('drizzle-orm');

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const DB_AVAILABLE = Boolean(process.env.DATABASE_URL);
const PLAYBACK_SECRET = process.env.MEDIA_PLAYBACK_SECRET || '';

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function sourceKeyFor(assetId) {
  return `media/source/${assetId}/original.mp4`;
}

function manifestKeyFor(assetId) {
  return `media/hls/${assetId}/index.m3u8`;
}

// ─── manifest success path (unit, injected object store) ────────────────────

describe('manifest success and missing segment verification', () => {
  const assetId = uid('asset');
  const sourceKey = sourceKeyFor(assetId);
  const manifestKey = manifestKeyFor(assetId);
  const segmentKeys = [
    `${manifestKey.slice(0, -'index.m3u8'.length)}segment-00000.ts`,
    `${manifestKey.slice(0, -'index.m3u8'.length)}segment-00001.ts`,
  ];
  const manifest = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXTINF:6.0,',
    'segment-00000.ts',
    '#EXTINF:4.0,',
    'segment-00001.ts',
    '#EXT-X-ENDLIST',
  ].join('\n');

  function objectStore(existing = [sourceKey, manifestKey, ...segmentKeys]) {
    const present = new Set(existing);
    return {
      async headObject(input) {
        return present.has(input.key);
      },
      async readObjectText(input) {
        if (!present.has(input.key)) {
          const error = new Error('missing object');
          error.code = 'MEDIA_OBJECT_NOT_FOUND';
          throw error;
        }
        return manifest;
      },
    };
  }

  test('server-resolved assetId verifies the full object set and rewrites segment URLs', async () => {
    const { readVerifiedHlsManifest } =
      await import('../../src/modules/media/manifest.ts');
    const { rewriteHlsManifest } =
      await import('../../src/modules/media/manifest.ts');

    const verified = await readVerifiedHlsManifest({
      assetId,
      sourceKey,
      manifestKey,
      objectStore: objectStore(),
    });
    assert.equal(verified, manifest);

    const rewritten = await rewriteHlsManifest({
      assetId,
      manifestKey,
      manifest: verified,
      signSegment: async (key) => `https://signed.example/${key}`,
    });
    assert.ok(rewritten.includes('https://signed.example/'));
    assert.ok(
      rewritten.includes(`media/hls/${assetId}/segment-00000.ts`),
      'segment key must derive from the server assetId and manifest key'
    );
    assert.ok(
      !rewritten.includes('\nsegment-00000.ts\n'),
      'raw segment names must not survive rewriting'
    );
  });

  test('missing segment fails the object verification before any URL is returned', async () => {
    const { readVerifiedHlsManifest } =
      await import('../../src/modules/media/manifest.ts');
    await assert.rejects(
      readVerifiedHlsManifest({
        assetId,
        sourceKey,
        manifestKey,
        objectStore: objectStore([sourceKey, manifestKey]),
      }),
      (error) => error.code === 'MEDIA_HLS_OBJECT_MISSING'
    );
  });

  test('manifest missing on the asset row fails key validation without storage', async () => {
    const { readVerifiedHlsManifest } =
      await import('../../src/modules/media/manifest.ts');
    await assert.rejects(
      readVerifiedHlsManifest({
        assetId,
        sourceKey,
        manifestKey: '',
        objectStore: objectStore(),
      }),
      (error) => error.code === 'MEDIA_HLS_MANIFEST_KEY_INVALID'
    );
  });
});

// ─── learning page manifest loading (static contract) ───────────────────────

describe('learning page manifest loading contract', () => {
  test('lesson page renders the HLS player only for a linked video outside preview', async () => {
    const page = await read(
      'src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'
    );
    assert.match(page, /lesson\.videoAssetId && !preview/);
    assert.match(page, /<HlsLessonPlayer/);
    assert.match(page, /lessonId=\{lesson\.id\}/);
    assert.match(page, /initialPosition=\{current\.positionSeconds\}/);
  });

  test('player authorizes through the lesson token route and loads the manifest URL', async () => {
    const player = await read('src/components/learner/hls-player.tsx');
    assert.match(
      player,
      /apiPost<PlaybackAuthorization>\(\s*`\/api\/me\/lessons\/\$\{lessonId\}\/playback-token`/
    );
    assert.match(player, /hls\.loadSource\(manifestUrl\)/);
    assert.match(player, /video\.src = manifestUrl/);
    assert.match(player, /authorization\?\.manifestUrl/);
  });

  test('manifest route returns private no-store mpegurl and never echoes storage keys', async () => {
    const [route, service] = await Promise.all([
      read('src/routes/api/me/playback/$playbackToken/manifest[.]m3u8.ts'),
      read('src/modules/media/playback-service.ts'),
    ]);
    assert.match(route, /getLearnerPlaybackManifest/);
    assert.match(route, /application\/vnd\.apple\.mpegurl/);
    assert.match(route, /Cache-Control['"]:\s*['"]private, no-store/);
    assert.doesNotMatch(route, /sourceKey/);
    assert.doesNotMatch(route, /manifestKey/);
    assert.doesNotMatch(route, /bucket/);
    assert.match(service, /getSignedHlsManifest/);
    assert.match(service, /assertKeyBucketClass/);
  });

  test('lesson write routes accept only an assetId, never a client COS key', async () => {
    const [create, update] = await Promise.all([
      read('src/routes/api/admin/chapters/$chapterId/lessons.ts'),
      read('src/routes/api/admin/lessons/$lessonId.ts'),
    ]);
    for (const route of [create, update]) {
      assert.match(route, /body\.videoAssetId/);
      assert.doesNotMatch(route, /sourceKey|cosKey|manifestKey|bucket/);
    }
  });
});

// ─── DB-backed behavioral tests ─────────────────────────────────────────────

describe(
  'course lesson media association (PostgreSQL)',
  { skip: !DB_AVAILABLE },
  () => {
    let database;
    let schema;
    let createLesson;
    let updateLesson;
    const actorId = uid('actor');

    before(async () => {
      const { db } = await import('../../src/core/db/index.ts');
      schema = await import('../../src/config/db/schema.ts');
      const contentService =
        await import('../../src/modules/courses/content-service.ts');
      createLesson = contentService.createLesson;
      updateLesson = contentService.updateLesson;
      database = db();
      await database
        .insert(schema.user)
        .values({
          id: actorId,
          name: 'Course Media Actor',
          email: `${actorId}@fixture.test`,
        })
        .onConflictDoNothing();
    });

    function readyHlsAsset(assetId) {
      return {
        id: assetId,
        kind: 'video',
        bucketClass: 'private-business',
        title: 'Ready HLS Video',
        sourceKey: sourceKeyFor(assetId),
        manifestKey: manifestKeyFor(assetId),
        status: 'ready',
        createdBy: actorId,
        durationSeconds: 120,
      };
    }

    async function seedCourseWithLesson(options = {}) {
      const courseId = uid('course');
      const chapterId = uid('chapter');
      const lessonId = uid('lesson');
      await database.insert(schema.course).values({
        id: courseId,
        title: 'Course Media Association',
        category: '',
        excerpt: 'Course media association excerpt',
        contentHtml: '<p>course</p>',
        accessPolicy: 'free',
        isPublished: false,
        draftVersion: 0,
        sortOrder: 0,
        createdBy: actorId,
      });
      await database.insert(schema.chapter).values({
        id: chapterId,
        courseId,
        title: 'Chapter',
        sortOrder: 0,
        unlockDay: 1,
      });
      await database.insert(schema.lesson).values({
        id: lessonId,
        chapterId,
        title: 'Lesson',
        videoAssetId: options.videoAssetId ?? null,
        isRequired: true,
        sortOrder: 0,
      });
      return { courseId, chapterId, lessonId };
    }

    test('lesson create accepts a ready HLS video asset', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { courseId, chapterId } = await seedCourseWithLesson();
      const lesson = await createLesson({
        chapterId,
        title: 'New lesson with ready video',
        videoAssetId: assetId,
        expectedDraftVersion: 0,
        actorId,
      });
      assert.equal(lesson.videoAssetId, assetId);
      assert.equal(lesson.chapterId, chapterId);
      const [course] = await database
        .select({ draftVersion: schema.course.draftVersion })
        .from(schema.course)
        .where(eq(schema.course.id, courseId))
        .limit(1);
      assert.equal(course?.draftVersion, 1);
    });

    for (const [label, patch] of [
      ['processing', { status: 'processing', manifestKey: null }],
      ['failed', { status: 'failed', manifestKey: null }],
    ]) {
      test(`lesson create rejects a ${label} video asset`, async () => {
        const assetId = uid('asset');
        await database
          .insert(schema.mediaAsset)
          .values({ ...readyHlsAsset(assetId), ...patch });
        const { chapterId } = await seedCourseWithLesson();
        await assert.rejects(
          createLesson({
            chapterId,
            title: 'Lesson with non-ready video',
            videoAssetId: assetId,
            expectedDraftVersion: 0,
            actorId,
          }),
          (error) => error.code === 'MEDIA_NOT_READY'
        );
      });
    }

    test('lesson create rejects a deleted video asset', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values({
        ...readyHlsAsset(assetId),
        deletedAt: new Date(),
      });
      const { chapterId } = await seedCourseWithLesson();
      await assert.rejects(
        createLesson({
          chapterId,
          title: 'Lesson with deleted video',
          videoAssetId: assetId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });

    test('lesson create rejects a non-video asset', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values({
        ...readyHlsAsset(assetId),
        kind: 'image',
      });
      const { chapterId } = await seedCourseWithLesson();
      await assert.rejects(
        createLesson({
          chapterId,
          title: 'Lesson with image asset',
          videoAssetId: assetId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });

    test('lesson create rejects a ready video without an HLS manifest', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values({
        ...readyHlsAsset(assetId),
        manifestKey: null,
      });
      const { chapterId } = await seedCourseWithLesson();
      await assert.rejects(
        createLesson({
          chapterId,
          title: 'Lesson with manifest-missing video',
          videoAssetId: assetId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });

    test('assignment video (video-scan) cannot be linked to a course lesson', async () => {
      const assetId = uid('asset');
      // video-scan assets keep manifestKey null (frozen spec §7/§12).
      await database.insert(schema.mediaAsset).values({
        ...readyHlsAsset(assetId),
        sourceKey: `assignment-media/${actorId}/${assetId}/original.mp4`,
        manifestKey: null,
      });
      const { chapterId } = await seedCourseWithLesson();
      await assert.rejects(
        createLesson({
          chapterId,
          title: 'Lesson with assignment video',
          videoAssetId: assetId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );

      // Even a forged HLS manifest key cannot make an assignment video valid.
      await database
        .update(schema.mediaAsset)
        .set({ manifestKey: manifestKeyFor(assetId) })
        .where(eq(schema.mediaAsset.id, assetId));
      const { chapterId: secondChapterId } = await seedCourseWithLesson();
      await assert.rejects(
        createLesson({
          chapterId: secondChapterId,
          title: 'Lesson with forged assignment HLS key',
          videoAssetId: assetId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });

    test('lesson update rejects switching to a processing asset', async () => {
      const readyAssetId = uid('asset');
      const processingAssetId = uid('asset');
      await database
        .insert(schema.mediaAsset)
        .values(readyHlsAsset(readyAssetId));
      await database.insert(schema.mediaAsset).values({
        ...readyHlsAsset(processingAssetId),
        status: 'processing',
        manifestKey: null,
      });
      const { lessonId } = await seedCourseWithLesson({
        videoAssetId: readyAssetId,
      });
      await assert.rejects(
        updateLesson({
          lessonId,
          videoAssetId: processingAssetId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });

    test('lesson update accepts a ready HLS asset', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { lessonId } = await seedCourseWithLesson();
      const updated = await updateLesson({
        lessonId,
        videoAssetId: assetId,
        expectedDraftVersion: 0,
        actorId,
      });
      assert.equal(updated.videoAssetId, assetId);
    });
  }
);

describe('course publish gating (PostgreSQL)', { skip: !DB_AVAILABLE }, () => {
  let database;
  let schema;
  let publishCourse;
  let contentService;
  const actorId = uid('actor');

  before(async () => {
    const { db } = await import('../../src/core/db/index.ts');
    schema = await import('../../src/config/db/schema.ts');
    contentService =
      await import('../../src/modules/courses/content-service.ts');
    publishCourse = contentService.publishCourse;
    database = db();
    await database
      .insert(schema.user)
      .values({
        id: actorId,
        name: 'Publish Actor',
        email: `${actorId}@fixture.test`,
      })
      .onConflictDoNothing();
  });

  async function seedCourseWithLesson(options = {}) {
    const courseId = uid('course');
    const chapterId = uid('chapter');
    const lessonId = uid('lesson');
    await database.insert(schema.course).values({
      id: courseId,
      title: 'Publish Gating Course',
      category: '',
      excerpt: 'Publish gating excerpt',
      contentHtml: '<p>course</p>',
      accessPolicy: 'free',
      isPublished: false,
      draftVersion: 0,
      sortOrder: 0,
      createdBy: actorId,
    });
    await database.insert(schema.chapter).values({
      id: chapterId,
      courseId,
      title: 'Chapter',
      sortOrder: 0,
      unlockDay: 1,
    });
    await database.insert(schema.lesson).values({
      id: lessonId,
      chapterId,
      title: 'Lesson',
      videoAssetId: options.videoAssetId ?? null,
      isRequired: true,
      sortOrder: 0,
    });
    return { courseId, lessonId };
  }

  function readyHlsAsset(assetId) {
    return {
      id: assetId,
      kind: 'video',
      bucketClass: 'private-business',
      title: 'Ready HLS Video',
      sourceKey: sourceKeyFor(assetId),
      manifestKey: manifestKeyFor(assetId),
      status: 'ready',
      createdBy: actorId,
      durationSeconds: 120,
    };
  }

  async function versionCount(courseId) {
    const [row] = await database
      .select({ count: sql`count(*)` })
      .from(schema.courseVersion)
      .where(eq(schema.courseVersion.courseId, courseId));
    return Number(row?.count || 0);
  }

  test('course with no linked video publishes', async () => {
    const { courseId } = await seedCourseWithLesson();
    const published = await publishCourse({
      courseId,
      expectedDraftVersion: 0,
      actorId,
    });
    assert.equal(published.isPublished, true);
    assert.equal(await versionCount(courseId), 1);
  });

  for (const [label, patch] of [
    ['processing', { status: 'processing', manifestKey: null }],
    ['failed', { status: 'failed', manifestKey: null }],
  ]) {
    test(`publish rejects a lesson linked to a ${label} video`, async () => {
      const assetId = uid('asset');
      await database
        .insert(schema.mediaAsset)
        .values({ ...readyHlsAsset(assetId), ...patch });
      const { courseId } = await seedCourseWithLesson({
        videoAssetId: assetId,
      });
      await assert.rejects(
        publishCourse({
          courseId,
          expectedDraftVersion: 0,
          actorId,
        }),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
      assert.equal(await versionCount(courseId), 0);
    });
  }

  test('publish rejects a ready video whose HLS manifest is missing and reconciles it', async () => {
    const assetId = uid('asset');
    await database.insert(schema.mediaAsset).values({
      ...readyHlsAsset(assetId),
      manifestKey: null,
    });
    const { courseId } = await seedCourseWithLesson({
      videoAssetId: assetId,
    });
    await assert.rejects(
      publishCourse({
        courseId,
        expectedDraftVersion: 0,
        actorId,
      }),
      (error) => error.code === 'MEDIA_NOT_READY'
    );
    assert.equal(await versionCount(courseId), 0);
    const [asset] = await database
      .select({ status: schema.mediaAsset.status })
      .from(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, assetId))
      .limit(1);
    assert.equal(asset?.status, 'failed');
  });
});

describe(
  'learner playback authorization (PostgreSQL)',
  { skip: !DB_AVAILABLE || !PLAYBACK_SECRET },
  () => {
    let database;
    let schema;
    let issueLearnerPlaybackToken;
    let getLearnerPlaybackManifest;
    let createPlaybackTokenService;
    const actorId = uid('actor');
    const learnerId = uid('learner');
    const otherLearnerId = uid('other');

    before(async () => {
      const { db } = await import('../../src/core/db/index.ts');
      schema = await import('../../src/config/db/schema.ts');
      const playback =
        await import('../../src/modules/media/playback-service.ts');
      const tokenModule =
        await import('../../src/modules/media/playback-token.ts');
      issueLearnerPlaybackToken = playback.issueLearnerPlaybackToken;
      getLearnerPlaybackManifest = playback.getLearnerPlaybackManifest;
      createPlaybackTokenService = tokenModule.createPlaybackTokenService;
      database = db();
      await database
        .insert(schema.user)
        .values([
          {
            id: actorId,
            name: 'Playback Actor',
            email: `${actorId}@fixture.test`,
          },
          {
            id: learnerId,
            name: 'Playback Learner',
            email: `${learnerId}@fixture.test`,
          },
          {
            id: otherLearnerId,
            name: 'Other Learner',
            email: `${otherLearnerId}@fixture.test`,
          },
        ])
        .onConflictDoNothing();
    });

    function readyHlsAsset(assetId) {
      return {
        id: assetId,
        kind: 'video',
        bucketClass: 'private-business',
        title: 'Ready HLS Video',
        sourceKey: sourceKeyFor(assetId),
        manifestKey: manifestKeyFor(assetId),
        status: 'ready',
        createdBy: actorId,
        durationSeconds: 120,
      };
    }

    function buildSnapshot(courseId, chapterId, lessonId, videoAssetId) {
      return {
        id: courseId,
        title: 'Playback Course',
        category: '',
        excerpt: 'Playback excerpt',
        contentHtml: '<p>course</p>',
        coverAssetId: null,
        accessPolicy: 'restricted',
        accessDays: 30,
        sortOrder: 0,
        draftVersion: 0,
        teacherUserIds: [],
        chapters: [
          {
            id: chapterId,
            courseId,
            title: 'Chapter',
            sortOrder: 0,
            unlockDay: 1,
            lessons: [
              {
                id: lessonId,
                chapterId,
                title: 'Lesson',
                description: null,
                videoAssetId,
                isRequired: true,
                sortOrder: 0,
                assignments: [],
              },
            ],
          },
        ],
      };
    }

    async function seedPublishedCourse({
      assetId,
      accessPolicy = 'restricted',
      isPublished = true,
      publishedVersionId,
    }) {
      const courseId = uid('course');
      const chapterId = uid('chapter');
      const lessonId = uid('lesson');
      const versionId = publishedVersionId ?? uid('version');
      // course.published_version_id references course_version, so the version
      // row must exist before the published pointer can be set.
      await database.insert(schema.course).values({
        id: courseId,
        title: 'Playback Course',
        category: '',
        excerpt: 'Playback excerpt',
        contentHtml: '<p>course</p>',
        accessPolicy,
        isPublished,
        draftVersion: 0,
        publishedVersionId: null,
        publishedAt: null,
        sortOrder: 0,
        createdBy: actorId,
      });
      await database.insert(schema.chapter).values({
        id: chapterId,
        courseId,
        title: 'Chapter',
        sortOrder: 0,
        unlockDay: 1,
      });
      await database.insert(schema.lesson).values({
        id: lessonId,
        chapterId,
        title: 'Lesson',
        videoAssetId: assetId ?? null,
        isRequired: true,
        sortOrder: 0,
      });
      await database.insert(schema.courseVersion).values({
        id: versionId,
        courseId,
        versionNo: 1,
        draftVersion: 0,
        title: 'Playback Course',
        category: '',
        excerpt: 'Playback excerpt',
        contentHtml: '<p>course</p>',
        coverAssetId: null,
        accessPolicy,
        accessDays: 30,
        sortOrder: 0,
        snapshotJson: buildSnapshot(
          courseId,
          chapterId,
          lessonId,
          assetId ?? null
        ),
        createdBy: actorId,
        createdAt: new Date(),
      });
      await database
        .update(schema.course)
        .set({
          publishedVersionId: versionId,
          publishedAt: isPublished ? new Date() : null,
        })
        .where(eq(schema.course.id, courseId));
      return { courseId, lessonId };
    }

    async function grantAccess(
      courseId,
      userId,
      { expiresAt, revokedAt } = {}
    ) {
      const now = new Date();
      await database.insert(schema.courseAccessGrant).values({
        id: uid('grant'),
        courseId,
        userId,
        sourceType: 'behavior-test',
        sourceId: `${courseId}:${userId}`,
        startsAt: new Date(now.getTime() - 60 * 60 * 1000),
        expiresAt:
          expiresAt ?? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        grantedBy: actorId,
        reason: 'playback behavior test',
        revokedAt: revokedAt ?? null,
      });
    }

    test('token issuance rejects an unpublished course', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { lessonId } = await seedPublishedCourse({
        assetId,
        isPublished: false,
      });
      await assert.rejects(
        issueLearnerPlaybackToken(learnerId, lessonId),
        (error) => error.code === 'COURSE_NOT_PUBLISHED'
      );
    });

    test('token issuance requires active course access', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { lessonId } = await seedPublishedCourse({ assetId });
      await assert.rejects(
        issueLearnerPlaybackToken(learnerId, lessonId),
        (error) => error.code === 'COURSE_ACCESS_REQUIRED'
      );
    });

    test('token issuance rejects a processing asset before any storage access', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values({
        ...readyHlsAsset(assetId),
        status: 'processing',
        manifestKey: null,
      });
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId);
      await assert.rejects(
        issueLearnerPlaybackToken(learnerId, lessonId),
        (error) => error.code === 'MEDIA_NOT_READY'
      );
    });

    test('ready asset passes access checks and proceeds to storage verification', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId);
      // No R2/COS credentials in the backend harness: the deterministic error
      // proves access + readiness checks passed and only storage is missing.
      await assert.rejects(
        issueLearnerPlaybackToken(learnerId, lessonId),
        (error) => error.code === 'MEDIA_STORAGE_UNAVAILABLE'
      );
    });

    test('manifest rejects a token minted for another user', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId);
      const token = createPlaybackTokenService(
        PLAYBACK_SECRET
      ).signMePlaybackToken({
        userId: otherLearnerId,
        lessonId,
        assetId,
      });
      await assert.rejects(
        getLearnerPlaybackManifest(learnerId, token),
        (error) => error.code === 'PLAYBACK_TOKEN_INVALID'
      );
    });

    test('manifest rejects a token bound to a different asset', async () => {
      const assetId = uid('asset');
      const otherAssetId = uid('asset');
      await database
        .insert(schema.mediaAsset)
        .values([readyHlsAsset(assetId), readyHlsAsset(otherAssetId)]);
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId);
      const token = createPlaybackTokenService(
        PLAYBACK_SECRET
      ).signMePlaybackToken({
        userId: learnerId,
        lessonId,
        assetId: otherAssetId,
      });
      await assert.rejects(
        getLearnerPlaybackManifest(learnerId, token),
        (error) => error.code === 'PLAYBACK_TOKEN_INVALID'
      );
    });

    test('manifest rejects an expired token', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId);
      const token = createPlaybackTokenService(
        PLAYBACK_SECRET,
        -1000
      ).signMePlaybackToken({
        userId: learnerId,
        lessonId,
        assetId,
      });
      await assert.rejects(
        getLearnerPlaybackManifest(learnerId, token),
        (error) => error.code === 'PLAYBACK_TOKEN_INVALID'
      );
    });

    test('manifest rejects after course access is revoked', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId);
      const token = createPlaybackTokenService(
        PLAYBACK_SECRET
      ).signMePlaybackToken({ userId: learnerId, lessonId, assetId });
      await database
        .update(schema.courseAccessGrant)
        .set({ revokedAt: new Date() })
        .where(eq(schema.courseAccessGrant.userId, learnerId));
      await assert.rejects(
        getLearnerPlaybackManifest(learnerId, token),
        (error) => error.code === 'COURSE_ACCESS_REQUIRED'
      );
    });

    test('manifest rejects after course access expires', async () => {
      const assetId = uid('asset');
      await database.insert(schema.mediaAsset).values(readyHlsAsset(assetId));
      const { courseId, lessonId } = await seedPublishedCourse({ assetId });
      await grantAccess(courseId, learnerId, {
        expiresAt: new Date(Date.now() - 60 * 1000),
      });
      const token = createPlaybackTokenService(
        PLAYBACK_SECRET
      ).signMePlaybackToken({ userId: learnerId, lessonId, assetId });
      await assert.rejects(
        getLearnerPlaybackManifest(learnerId, token),
        (error) => error.code === 'COURSE_ACCESS_REQUIRED'
      );
    });
  }
);
