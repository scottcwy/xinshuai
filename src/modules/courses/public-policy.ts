import type { PublicImage } from '@/modules/public-content/media';

export type PublicCourseSummary = {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  coverImage: PublicImage | null;
  accessPolicy: string;
};

export type PublicCourseLesson = {
  id: string;
  title: string;
  isRequired: boolean;
  sortOrder: number;
};

export type PublicCourseChapter = {
  id: string;
  title: string;
  sortOrder: number;
  lessons: PublicCourseLesson[];
};

export function toPublicCourseSummary(input: PublicCourseSummary) {
  return {
    id: input.id,
    title: input.title,
    category: input.category,
    excerpt: input.excerpt,
    coverImage: input.coverImage,
    accessPolicy: input.accessPolicy,
  };
}

export function toPublicCourseDetail(
  input: PublicCourseSummary,
  chapters: PublicCourseChapter[]
) {
  return {
    ...toPublicCourseSummary(input),
    chapters: chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      sortOrder: chapter.sortOrder,
      lessons: chapter.lessons.map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        isRequired: lesson.isRequired,
        sortOrder: lesson.sortOrder,
      })),
    })),
  };
}
