import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  toPublicCourseDetail,
  toPublicCourseSummary,
} from '../../src/modules/courses/public-policy.ts';

const root = new URL('../../', import.meta.url);

async function readIfPresent(path) {
  try {
    return await readFile(new URL(path, root), 'utf8');
  } catch {
    return '';
  }
}

test('public course routes expose only published course summaries', async () => {
  const [listRoute, detailRoute, service, policy, api, academy, card] =
    await Promise.all([
      readIfPresent('src/routes/api/public/courses.ts'),
      readIfPresent('src/routes/api/public/courses/$courseId.ts'),
      readIfPresent('src/modules/courses/public-service.ts'),
      readIfPresent('src/modules/courses/public-policy.ts'),
      readIfPresent('docs/backend/API.md'),
      readIfPresent('src/blocks/staraigc/academy-page.tsx'),
      readIfPresent('src/components/learner/course-card.tsx'),
    ]);

  assert.match(listRoute, /createFileRoute\('\/api\/public\/courses'\)/);
  assert.match(listRoute, /listPublicCourses/);
  assert.doesNotMatch(listRoute, /requireActiveSessionUser|requirePermission/);
  assert.match(
    detailRoute,
    /createFileRoute\('\/api\/public\/courses\/\$courseId'\)/
  );
  assert.match(detailRoute, /getPublicCourse/);
  assert.doesNotMatch(
    detailRoute,
    /requireActiveSessionUser|requirePermission/
  );
  assert.match(service, /eq\(course\.isPublished, true\)/);
  assert.match(service, /isNull\(course\.deletedAt\)/);
  assert.match(service, /toPublicCourseSummary/);
  assert.doesNotMatch(
    service,
    /course\.contentHtml|lesson\.assignmentId|lesson\.videoAssetId/
  );
  assert.match(policy, /toPublicCourseSummary/);
  assert.match(policy, /toPublicCourseDetail/);
  assert.match(api, /目录摘要不包含.*`contentHtml`/s);
  assert.match(academy, /kind: course\.coverImage \? 'image' : 'placeholder'/);
  assert.match(academy, /src: course\.coverImage\?\.url/);
  assert.match(card, /src=\{course\.coverImage\.url\}/);
});

test('public course projection resolves cover to a public image and drops raw ids', () => {
  const summary = toPublicCourseSummary({
    id: 'course-id',
    title: '课程标题',
    category: '分类',
    excerpt: '公开简介',
    coverImage: { id: 'public-cover-id', url: 'https://cdn.example/cover.png' },
    accessPolicy: 'restricted',
    contentHtml: '<p>private</p>',
    accessDays: 30,
  });

  assert.deepEqual(summary, {
    id: 'course-id',
    title: '课程标题',
    category: '分类',
    excerpt: '公开简介',
    coverImage: {
      id: 'public-cover-id',
      url: 'https://cdn.example/cover.png',
    },
    accessPolicy: 'restricted',
  });
  assert.equal('coverAssetId' in summary, false);
  assert.equal('contentHtml' in summary, false);

  const detail = toPublicCourseDetail(summary, [
    {
      id: 'chapter-id',
      title: '章节标题',
      sortOrder: 0,
      lessons: [
        {
          id: 'lesson-id',
          title: '小节标题',
          description: '小节说明',
          isRequired: true,
          sortOrder: 0,
          assignmentId: 'private-assignment-id',
          videoAssetId: 'private-video-id',
        },
      ],
    },
  ]);

  assert.deepEqual(detail.chapters[0].lessons[0], {
    id: 'lesson-id',
    title: '小节标题',
    isRequired: true,
    sortOrder: 0,
  });
  assert.equal('contentHtml' in detail, false);
  assert.equal('coverAssetId' in detail, false);
  assert.equal('description' in detail.chapters[0].lessons[0], false);
  assert.equal('videoAssetId' in detail.chapters[0].lessons[0], false);
  assert.equal('assignmentId' in detail.chapters[0].lessons[0], false);
});

test('public course service resolves cover images via public image map', async () => {
  const service = await readIfPresent('src/modules/courses/public-service.ts');

  assert.match(service, /publicImageMap/);
  assert.match(service, /requirePublicImage/);
  assert.match(
    service,
    /coverImage: requirePublicImage\(images, row\.coverAssetId\)/
  );
  assert.match(
    service,
    /coverImage: requirePublicImage\(images, targetCourse\.coverAssetId\)/
  );
  assert.doesNotMatch(service, /getPublicAssetUrl\(row\.coverAssetId\)/);
});
