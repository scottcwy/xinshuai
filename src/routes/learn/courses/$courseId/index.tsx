import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  ArrowLeft,
  CalendarClock,
  FileCheck2,
  History,
  ShieldCheck,
} from 'lucide-react';
import { z } from 'zod';

import { Link } from '@/core/i18n/navigation';
import { ApiError, apiGet, type PageResult } from '@/lib/api-client';
import {
  flattenCourseLessons,
  formatChinaDate,
  latestActiveGrantExpiry,
  mergeLessonProgress,
  type CourseAccessGrant,
  type LearnerCourseAssignments,
  type LearnerCourseDetail,
  type LessonProgress,
} from '@/lib/learner-academy';
import { useAllLearnerCourses } from '@/hooks/use-learner-courses';
import { CourseOutline } from '@/components/learner/course-outline';
import {
  LearnerLoading,
  LearnerQueryError,
  RefreshNotice,
} from '@/components/learner/query-state';

export const Route = createFileRoute('/learn/courses/$courseId/')({
  validateSearch: z.object({
    courseVersionId: z.string().trim().min(1).optional(),
  }),
  component: LearnerCoursePage,
});

function LearnerCoursePage() {
  const { courseId } = Route.useParams();
  const { courseVersionId: requestedCourseVersionId } = Route.useSearch();
  const coursesQuery = useAllLearnerCourses();
  const summary = coursesQuery.data?.items.find(
    (course) => course.id === courseId
  );
  const historical = summary?.accessState === 'historical';

  const learnerDetailQuery = useQuery({
    queryKey: [
      'learner-course',
      courseId,
      requestedCourseVersionId ?? 'current',
    ],
    queryFn: () =>
      apiGet<LearnerCourseDetail>(
        `/api/me/courses/${courseId}${requestedCourseVersionId ? `?courseVersionId=${encodeURIComponent(requestedCourseVersionId)}` : ''}`
      ),
    enabled: Boolean(summary && !historical),
    refetchOnMount: 'always',
    retry: false,
  });
  const publicDetailQuery = useQuery({
    queryKey: [
      'public-course',
      courseId,
      requestedCourseVersionId ?? 'current',
    ],
    queryFn: () =>
      apiGet<LearnerCourseDetail>(
        `/api/public/courses/${courseId}${requestedCourseVersionId ? `?courseVersionId=${encodeURIComponent(requestedCourseVersionId)}` : ''}`
      ),
    enabled: Boolean(summary && historical),
    refetchOnMount: 'always',
    retry: false,
  });
  const detailQuery = historical ? publicDetailQuery : learnerDetailQuery;
  const loadedCourseVersionId = detailQuery.data?.courseVersionId;
  const progressQuery = useQuery({
    queryKey: ['learner-course-progress', courseId],
    queryFn: () =>
      apiGet<PageResult<LessonProgress>>(
        `/api/me/courses/${courseId}/progress?page=1&pageSize=100`
      ),
    enabled: Boolean(summary),
    retry: false,
  });
  const grantsQuery = useQuery({
    queryKey: ['learner-course-grants', courseId],
    queryFn: () =>
      apiGet<PageResult<CourseAccessGrant>>(
        `/api/me/course-access-grants?courseId=${encodeURIComponent(courseId)}&page=1&pageSize=100`
      ),
    enabled: Boolean(
      summary && !historical && summary.accessPolicy === 'restricted'
    ),
    retry: false,
  });
  const historicalAssignmentsQuery = useQuery({
    queryKey: [
      'learner-course-assignments',
      courseId,
      historical ? 'historical' : 'available',
      loadedCourseVersionId ?? 'pending',
    ],
    queryFn: () => {
      if (!loadedCourseVersionId) {
        throw new Error('课程发布版本尚未加载');
      }
      return apiGet<LearnerCourseAssignments>(
        `/api/me/courses/${courseId}/assignments?courseVersionId=${encodeURIComponent(loadedCourseVersionId)}`
      );
    },
    enabled: Boolean(
      summary && loadedCourseVersionId && !detailQuery.isFetching
    ),
    refetchOnMount: 'always',
    retry: false,
  });

  if (coursesQuery.isPending || (summary && detailQuery.isFetching)) {
    return (
      <main className="mx-auto w-[min(100%-2rem,1120px)] py-10">
        <LearnerLoading label="正在加载课程目录" />
      </main>
    );
  }
  if (coursesQuery.isError) {
    return (
      <main className="mx-auto w-[min(100%-2rem,1120px)] py-10">
        <LearnerQueryError
          error={coursesQuery.error}
          onRetry={() => coursesQuery.refetch()}
        />
      </main>
    );
  }
  if (!summary) {
    return <MissingCourse />;
  }

  if (detailQuery.isError) {
    return (
      <main className="mx-auto w-[min(100%-2rem,1120px)] py-10">
        <LearnerQueryError
          error={detailQuery.error}
          onRetry={() => detailQuery.refetch()}
        />
      </main>
    );
  }
  const course = detailQuery.data;
  if (!course) return null;
  const assignmentItems =
    detailQuery.isFetching ||
    historicalAssignmentsQuery.isFetching ||
    historicalAssignmentsQuery.isError ||
    historicalAssignmentsQuery.data?.courseVersionId !== course.courseVersionId
      ? []
      : (historicalAssignmentsQuery.data?.items ?? []);
  const lessons = mergeLessonProgress(
    flattenCourseLessons(course.chapters),
    progressQuery.data?.items ?? []
  );
  const completed = lessons.filter(
    (lesson) => lesson.state === 'completed'
  ).length;
  const percentage = lessons.length
    ? Math.round((completed / lessons.length) * 100)
    : 0;
  const expiry = latestActiveGrantExpiry(grantsQuery.data?.items ?? []);

  return (
    <main className="mx-auto w-[min(100%-2rem,1120px)] py-10 sm:py-14">
      <Link
        href="/learn"
        className="inline-flex min-h-10 items-center gap-2 text-sm text-[var(--learner-muted)] hover:text-[var(--learner-ink)]"
      >
        <ArrowLeft className="size-4" />
        返回课程
      </Link>
      <header className="mt-5 grid gap-8 border-b border-[var(--learner-border-subtle)] pb-9 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[var(--learner-accent)]">
              {course.category}
            </span>
            <span className="border border-[var(--learner-border)] bg-[var(--learner-surface-muted)] px-2 py-1 text-[var(--learner-body)]">
              {course.accessPolicy === 'free' ? '免费课程' : '资格课程'}
            </span>
            {detailQuery.isFetching || progressQuery.isFetching ? (
              <RefreshNotice />
            ) : null}
          </div>
          <h1 className="mt-4 text-3xl leading-tight font-semibold break-words text-[var(--learner-ink)] sm:text-4xl">
            {course.title}
          </h1>
          {course.excerpt ? (
            <p className="learner-page__reading-copy mt-4 break-words">
              {course.excerpt}
            </p>
          ) : (
            <p className="mt-4 text-sm text-[var(--learner-quiet)]">
              课程介绍待补充
            </p>
          )}
          {historical ? (
            <div className="learner-page__warning mt-6 p-4">
              <p className="flex items-center gap-2 font-semibold text-[var(--learner-ink)]">
                <History className="size-4 text-[var(--learner-accent)]" />
                课程访问资格已结束
              </p>
              <p className="mt-2 text-sm leading-6 text-[var(--learner-body)]">
                下方仅展示公开目录和你的历史进度。无法播放新内容或新建作业提交。
              </p>
              <Link
                href="/contact"
                className="mt-3 inline-flex text-sm font-semibold text-[var(--learner-accent)]"
              >
                联系课程顾问
              </Link>
            </div>
          ) : course.accessPolicy === 'restricted' ? (
            <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-[var(--learner-body)]">
              <ShieldCheck className="size-4 text-[var(--learner-success)]" />
              <span>已获得课程访问资格</span>
              {expiry ? (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="size-4" />
                  有效至 {formatChinaDate(expiry)}
                </span>
              ) : null}
              {grantsQuery.error instanceof ApiError &&
              grantsQuery.error.status === 404 ? (
                <span role="status" className="text-[var(--learner-accent)]">
                  资格到期日接口正在接入
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        <section
          aria-label="课程进度"
          className="learner-page__surface-raised p-5 sm:p-6"
        >
          <p className="text-xs font-medium text-[var(--learner-muted)]">
            课程进度
          </p>
          <strong className="mt-3 block text-3xl font-semibold text-[var(--learner-ink)]">
            {completed}
            <span className="text-base font-normal text-[var(--learner-muted)]">
              {' '}
              / {lessons.length}
            </span>
          </strong>
          <p className="mt-2 text-xs leading-5 text-[var(--learner-body)]">
            已完成 {completed} 个小节，共 {lessons.length} 个
          </p>
          <div
            className="mt-5 h-1.5 overflow-hidden bg-[var(--learner-border-subtle)]"
            role="progressbar"
            aria-label="完成百分比"
            aria-valuenow={percentage}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full bg-[var(--learner-accent)]"
              style={{ width: `${percentage}%` }}
            />
          </div>
          <span className="mt-2 block text-right text-xs text-[var(--learner-muted)]">
            {percentage}%
          </span>
        </section>
      </header>

      <section aria-labelledby="course-outline-title" className="mt-8">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--learner-accent)]">
              课程结构
            </p>
            <h2
              id="course-outline-title"
              className="mt-2 text-xl font-semibold text-[var(--learner-ink)]"
            >
              章节目录
            </h2>
          </div>
          {progressQuery.isError ? (
            <span role="alert" className="text-xs text-[var(--learner-danger)]">
              历史进度暂未同步
            </span>
          ) : null}
        </div>
        {lessons.length ? (
          <div className="learner-page__surface overflow-hidden">
            <CourseOutline
              courseId={courseId}
              courseVersionId={course.courseVersionId}
              chapters={course.chapters}
              lessons={lessons}
              historical={historical}
            />
          </div>
        ) : (
          <p className="border border-dashed border-[var(--learner-border)] bg-[var(--learner-surface-muted)] p-7 text-sm text-[var(--learner-muted)]">
            该课程暂无已发布小节。
          </p>
        )}
      </section>

      <section aria-labelledby="course-assignments-title" className="mt-8">
        <p className="text-xs font-semibold text-[var(--learner-accent)]">
          {historical ? '历史记录' : '课程内容'}
        </p>
        <h2
          id="course-assignments-title"
          className="mt-2 text-xl font-semibold text-[var(--learner-ink)]"
        >
          {historical ? '历史作业与批改' : '课程作业'}
        </h2>
        {historicalAssignmentsQuery.isPending ? (
          <div className="mt-4">
            <LearnerLoading
              label={historical ? '正在加载历史作业' : '正在加载课程作业'}
              compact
            />
          </div>
        ) : null}
        {historicalAssignmentsQuery.isError ? (
          <div className="mt-4">
            <LearnerQueryError
              error={historicalAssignmentsQuery.error}
              onRetry={() => historicalAssignmentsQuery.refetch()}
              compact
            />
          </div>
        ) : null}
        {!historicalAssignmentsQuery.isPending &&
        !historicalAssignmentsQuery.isFetching &&
        !historicalAssignmentsQuery.isError &&
        historicalAssignmentsQuery.data?.courseVersionId ===
          course.courseVersionId &&
        assignmentItems.length === 0 ? (
          <p className="mt-4 border border-dashed border-[var(--learner-border)] bg-[var(--learner-surface-muted)] p-5 text-sm text-[var(--learner-muted)]">
            {historical
              ? '该课程没有可查看的历史提交。'
              : '该课程暂无已发布作业。'}
          </p>
        ) : null}
        <div className="mt-4 grid gap-3">
          {assignmentItems.map((item) => (
            <Link
              key={`${item.assignment.id}:${item.assignment.versionId}`}
              href={`/learn/assignments/${item.assignment.id}?courseVersionId=${encodeURIComponent(item.courseVersionId)}&lessonId=${encodeURIComponent(item.lessonId)}`}
              className="learner-page__surface flex min-w-0 items-center gap-3 p-4 text-[var(--learner-body)] transition hover:bg-[var(--learner-surface-raised)] hover:text-[var(--learner-ink)]"
            >
              <FileCheck2 className="size-4 shrink-0 text-[var(--learner-link)]" />
              <span className="min-w-0 flex-1">
                <strong className="block text-sm break-words text-[var(--learner-ink)]">
                  {item.assignment.name}
                </strong>
                <span className="mt-1 block text-xs break-words text-[var(--learner-muted)]">
                  {item.lessonTitle}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}

function MissingCourse() {
  return (
    <main className="mx-auto w-[min(100%-2rem,720px)] py-14">
      <div className="learner-page__surface p-8 text-center">
        <h1 className="text-xl font-semibold text-[var(--learner-ink)]">
          课程不存在或不可见
        </h1>
        <p className="mt-2 text-sm text-[var(--learner-body)]">
          请从你的课程列表重新进入。
        </p>
        <Link
          href="/learn"
          className="mt-5 inline-flex text-sm font-semibold text-[var(--learner-link)] hover:text-[var(--learner-accent)]"
        >
          返回我的课程
        </Link>
      </div>
    </main>
  );
}
