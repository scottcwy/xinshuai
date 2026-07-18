import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { chapter, course, lesson } from '@/config/db/schema';

import { assertCourseAccessPolicy } from './content-policy';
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
  id: course.id,
  title: course.title,
  category: course.category,
  excerpt: course.excerpt,
  coverAssetId: course.coverAssetId,
  accessPolicy: course.accessPolicy,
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
      .where(publicCourseWhere)
      .orderBy(asc(course.sortOrder), asc(course.id))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);

    return {
      items: rows.map(toSummary),
      total: Number(totalResult?.count || 0),
    };
  });
}

export async function getPublicCourse(courseId: string) {
  return db().transaction(async (tx: any) => {
    const [targetCourse] = await tx
      .select(publicCourseFields)
      .from(course)
      .where(and(eq(course.id, courseId), publicCourseWhere))
      .limit(1);
    if (!targetCourse) throw publicCourseError('NOT_FOUND', '课程不存在');

    const chapters = await tx
      .select({
        id: chapter.id,
        title: chapter.title,
        sortOrder: chapter.sortOrder,
      })
      .from(chapter)
      .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)))
      .orderBy(asc(chapter.sortOrder), asc(chapter.id));

    const lessons = chapters.length
      ? await tx
          .select({
            id: lesson.id,
            chapterId: lesson.chapterId,
            title: lesson.title,
            isRequired: lesson.isRequired,
            sortOrder: lesson.sortOrder,
          })
          .from(lesson)
          .where(
            and(
              inArray(
                lesson.chapterId,
                chapters.map((item: { id: string }) => item.id)
              ),
              isNull(lesson.deletedAt)
            )
          )
          .orderBy(asc(lesson.sortOrder), asc(lesson.id))
      : [];

    const lessonsByChapter = new Map<string, PublicCourseChapter['lessons']>();
    for (const item of lessons) {
      const chapterLessons = lessonsByChapter.get(item.chapterId) || [];
      chapterLessons.push({
        id: item.id,
        title: item.title,
        isRequired: item.isRequired,
        sortOrder: item.sortOrder,
      });
      lessonsByChapter.set(item.chapterId, chapterLessons);
    }

    const chapterSummaries: PublicCourseChapter[] = chapters.map(
      (item: any) => ({
        id: item.id,
        title: item.title,
        sortOrder: item.sortOrder,
        lessons: lessonsByChapter.get(item.id) || [],
      })
    );

    return toPublicCourseDetail(toSummary(targetCourse), chapterSummaries);
  });
}
