import { and, asc, count, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { course, courseVersion } from '@/config/db/schema';
import {
  publicImageMap,
  requirePublicImage,
} from '@/modules/public-content/media';

import { assertCourseAccessPolicy } from './content-policy';
import { loadPublishedCourseSnapshot } from './lifecycle-service';
import {
  toPublicCourseDetail,
  toPublicCourseSummary,
  type PublicCourseChapter,
  type PublicCourseSummary,
} from './public-policy';

type PublicCourseError = Error & { code: string };

function publicCourseError(code: string, message: string): PublicCourseError {
  const error = new Error(message) as PublicCourseError;
  error.code = code;
  return error;
}

const publicCourseFields = {
  id: courseVersion.courseId,
  title: courseVersion.title,
  category: courseVersion.category,
  excerpt: courseVersion.excerpt,
  coverAssetId: courseVersion.coverAssetId,
  accessPolicy: courseVersion.accessPolicy,
};

const publicCourseWhere = and(
  eq(course.isPublished, true),
  isNull(course.deletedAt)
);

function toSummary(input: PublicCourseSummary) {
  assertCourseAccessPolicy(input.accessPolicy);
  return toPublicCourseSummary(input);
}

export async function listPublicCourses(options: {
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const [totalResult] = await tx
      .select({ count: count() })
      .from(course)
      .where(publicCourseWhere);
    const rows = await tx
      .select(publicCourseFields)
      .from(course)
      .innerJoin(courseVersion, eq(courseVersion.id, course.publishedVersionId))
      .where(publicCourseWhere)
      .orderBy(asc(courseVersion.sortOrder), asc(courseVersion.courseId))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);

    const images = await publicImageMap(
      tx,
      rows.map((row: any) => row.coverAssetId)
    );

    return {
      items: rows.map((row: any) =>
        toSummary({
          id: row.id,
          title: row.title,
          category: row.category,
          excerpt: row.excerpt,
          coverImage: requirePublicImage(images, row.coverAssetId),
          accessPolicy: row.accessPolicy,
        })
      ),
      total: Number(totalResult?.count || 0),
    };
  });
}

export async function getPublicCourse(
  courseId: string,
  courseVersionId?: string
) {
  return db().transaction(async (tx: any) => {
    const published = await loadPublishedCourseSnapshot(
      tx,
      courseId,
      courseVersionId
    ).catch((error) => {
      if ((error as { code?: string })?.code === 'COURSE_NOT_PUBLISHED') {
        throw publicCourseError('NOT_FOUND', '课程不存在');
      }
      throw error;
    });
    const targetCourse = published.snapshot;
    const chapterSummaries: PublicCourseChapter[] = targetCourse.chapters.map(
      (item) => ({
        id: item.id,
        title: item.title,
        sortOrder: item.sortOrder,
        lessons: item.lessons.map((lesson) => ({
          id: lesson.id,
          title: lesson.title,
          isRequired: lesson.isRequired,
          sortOrder: lesson.sortOrder,
        })),
      })
    );
    const images = await publicImageMap(
      tx,
      targetCourse.coverAssetId ? [targetCourse.coverAssetId] : []
    );
    const summary = toSummary({
      id: targetCourse.id,
      title: targetCourse.title,
      category: targetCourse.category,
      excerpt: targetCourse.excerpt,
      coverImage: requirePublicImage(images, targetCourse.coverAssetId),
      accessPolicy: targetCourse.accessPolicy,
    });

    return {
      ...toPublicCourseDetail(summary, chapterSummaries),
      courseVersionId: published.versionId,
      isCurrentCourseVersion: published.isCurrentVersion,
    };
  });
}
