import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  ListTree,
  RotateCcw,
} from 'lucide-react';
import { z } from 'zod';

import { Link } from '@/core/i18n/navigation';
import { apiGet, apiPut, type PageResult } from '@/lib/api-client';
import {
  flattenCourseLessons,
  formatChinaDate,
  formatUnlockHint,
  mergeLessonProgress,
  type LearnerCourseDetail,
  type LearnerLessonDetail,
  type LessonProgress,
} from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';
import { useAllLearnerCourses } from '@/hooks/use-learner-courses';
import { useLearnerPreviewPermission } from '@/hooks/use-learner-preview';
import { AssignmentWorkspace } from '@/components/learner/assignment-workspace';
import { CourseOutline } from '@/components/learner/course-outline';
import { HlsLessonPlayer } from '@/components/learner/hls-player';
import {
  LearnerLoading,
  LearnerQueryError,
} from '@/components/learner/query-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';

export const Route = createFileRoute(
  '/learn/courses/$courseId/lessons/$lessonId'
)({
  validateSearch: z.object({
    courseVersionId: z.string().trim().min(1).optional(),
  }),
  component: LearnerLessonPage,
});

function LearnerLessonPage() {
  const { courseId, lessonId } = Route.useParams();
  const { courseVersionId: requestedCourseVersionId } = Route.useSearch();
  const queryClient = useQueryClient();
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [uncompleteOpen, setUncompleteOpen] = useState(false);
  const { preview } = useLearnerPreviewPermission();
  const coursesQuery = useAllLearnerCourses();
  const summary = coursesQuery.data?.items.find(
    (course) => course.id === courseId
  );
  const historical = summary?.accessState === 'historical';

  const structureQuery = useQuery({
    queryKey: [
      historical ? 'public-course' : 'learner-course',
      courseId,
      requestedCourseVersionId ?? 'current',
    ],
    queryFn: () =>
      historical
        ? apiGet<LearnerCourseDetail>(
            `/api/public/courses/${courseId}${requestedCourseVersionId ? `?courseVersionId=${encodeURIComponent(requestedCourseVersionId)}` : ''}`
          )
        : apiGet<LearnerCourseDetail>(
            `/api/me/courses/${courseId}${requestedCourseVersionId ? `?courseVersionId=${encodeURIComponent(requestedCourseVersionId)}` : ''}`
          ),
    enabled: Boolean(summary),
    refetchOnMount: 'always',
    retry: false,
  });
  const lockedLesson =
    structureQuery.data?.chapters.find((chapter) =>
      chapter.lessons.some((lesson) => lesson.id === lessonId)
    )?.unlockState === 'locked';
  const loadedCourseVersionId = structureQuery.data?.courseVersionId;
  const lessonQuery = useQuery({
    queryKey: ['learner-lesson', lessonId, loadedCourseVersionId ?? 'pending'],
    queryFn: () => {
      if (!loadedCourseVersionId) {
        throw new Error('课程发布版本尚未加载');
      }
      return apiGet<LearnerLessonDetail>(
        `/api/me/lessons/${lessonId}?courseVersionId=${encodeURIComponent(loadedCourseVersionId)}`
      );
    },
    enabled: Boolean(
      summary &&
      !historical &&
      !lockedLesson &&
      loadedCourseVersionId &&
      !structureQuery.isFetching
    ),
    refetchOnMount: 'always',
    retry: false,
  });
  const progressQuery = useQuery({
    queryKey: ['learner-course-progress', courseId],
    queryFn: () =>
      apiGet<PageResult<LessonProgress>>(
        `/api/me/courses/${courseId}/progress?page=1&pageSize=100`
      ),
    enabled: Boolean(summary),
    retry: false,
  });

  const progressMutation = useMutation({
    mutationFn: (body: { completed?: boolean; positionSeconds?: number }) =>
      apiPut<LessonProgress>(`/api/me/lessons/${lessonId}/progress`, body),
    onSuccess: () => {
      setSyncError('');
      queryClient.invalidateQueries({
        queryKey: ['learner-course-progress', courseId],
      });
    },
    onError: (error: Error) => setSyncError(error.message || '播放位置未同步'),
  });
  const saveProgress = progressMutation.mutateAsync;
  const savePosition = useCallback(
    async (positionSeconds: number, options?: { keepalive?: boolean }) => {
      const body = {
        positionSeconds: Math.max(0, Math.trunc(positionSeconds)),
      };
      if (options?.keepalive) {
        await apiPut<LessonProgress>(
          `/api/me/lessons/${lessonId}/progress`,
          body,
          { keepalive: true }
        );
        return;
      }
      await saveProgress(body);
    },
    [lessonId, saveProgress]
  );
  const handleSyncError = useCallback((error: unknown) => {
    setSyncError(error instanceof Error ? error.message : '进度未同步');
  }, []);

  if (
    coursesQuery.isPending ||
    (summary && structureQuery.isFetching) ||
    (summary && !historical && lessonQuery.isFetching)
  ) {
    return (
      <main className="mx-auto w-[min(100%-2rem,1320px)] py-8">
        <LearnerLoading label="正在加载小节" />
      </main>
    );
  }
  if (coursesQuery.isError) {
    return (
      <main className="mx-auto w-[min(100%-2rem,1120px)] py-8">
        <LearnerQueryError
          error={coursesQuery.error}
          onRetry={() => coursesQuery.refetch()}
        />
      </main>
    );
  }
  if (!summary) {
    return (
      <LessonBlocked
        title="小节不可见"
        description="请从你的课程列表重新进入。"
        courseId={courseId}
        courseVersionId={requestedCourseVersionId}
      />
    );
  }
  if (historical) {
    return (
      <LessonBlocked
        title="课程访问资格已结束"
        description="历史课程仅可查看目录、进度和历史提交，不能打开新小节或申请播放授权。"
        courseId={courseId}
        courseVersionId={requestedCourseVersionId}
      />
    );
  }
  if (structureQuery.isError || lessonQuery.isError) {
    const failed = structureQuery.isError ? structureQuery : lessonQuery;
    return (
      <main className="mx-auto w-[min(100%-2rem,1120px)] py-8">
        <LearnerQueryError
          error={failed.error}
          onRetry={() => failed.refetch()}
        />
      </main>
    );
  }
  const course = structureQuery.data;
  const lesson = lessonQuery.data;
  if (!course || !lesson) return null;

  const lessons = mergeLessonProgress(
    flattenCourseLessons(course.chapters),
    progressQuery.data?.items ?? []
  );
  const current = lessons.find((item) => item.id === lessonId);
  if (!current) {
    return (
      <LessonBlocked
        title="小节不在当前课程中"
        description="请从课程目录选择可学习的小节。"
        courseId={courseId}
        courseVersionId={course.courseVersionId}
      />
    );
  }
  const lockedChapter = course.chapters.find(
    (chapter) => chapter.id === current.chapterId
  );
  if (current.chapterUnlockState === 'locked') {
    return (
      <LessonBlocked
        title="章节尚未解锁"
        description={
          lockedChapter
            ? formatUnlockHint(lockedChapter)
            : '该章节按自然日解锁，暂不可进入。'
        }
        courseId={courseId}
        courseVersionId={course.courseVersionId}
      />
    );
  }

  const outline = (
    <CourseOutline
      courseId={courseId}
      courseVersionId={course.courseVersionId}
      chapters={course.chapters}
      lessons={lessons}
      currentLessonId={lessonId}
      onNavigate={() => setOutlineOpen(false)}
    />
  );

  return (
    <main className="mx-auto w-full max-w-[1440px] lg:grid lg:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className="sticky top-16 hidden h-[calc(100svh-4rem)] overflow-y-auto border-r border-[var(--learner-border-subtle)] bg-[var(--learner-header)] p-4 lg:block">
        <Link
          href={`/learn/courses/${courseId}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
          className="mb-4 flex min-h-10 items-center gap-2 px-2 text-sm text-[var(--learner-muted)] hover:text-[var(--learner-ink)]"
        >
          <ArrowLeft className="size-4" />
          返回课程
        </Link>
        <p className="px-2 pb-3 text-xs font-semibold text-[var(--learner-muted)]">
          课程目录
        </p>
        {outline}
      </aside>

      <div className="min-w-0 px-4 py-5 sm:px-6 sm:py-8 lg:px-9">
        <div className="mb-5 flex items-center justify-between gap-3 lg:hidden">
          <Link
            href={`/learn/courses/${courseId}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
            aria-label="返回课程"
            title="返回课程"
            className="grid size-10 shrink-0 place-items-center border border-[var(--learner-border)]"
          >
            <ArrowLeft className="size-4" />
          </Link>
          <span className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-[var(--learner-ink)]">
            {course.title}
          </span>
          <Drawer
            open={outlineOpen}
            onOpenChange={setOutlineOpen}
            direction="left"
          >
            <DrawerTrigger
              aria-label="打开课程目录"
              aria-expanded={outlineOpen}
              className="grid size-10 shrink-0 place-items-center border border-[var(--learner-border)] text-[var(--learner-ink)]"
            >
              <ListTree className="size-4" />
            </DrawerTrigger>
            <DrawerContent className="border-[var(--learner-border)] bg-[var(--learner-header)] text-[var(--learner-ink)]">
              <DrawerHeader className="border-b border-[var(--learner-border-subtle)]">
                <DrawerTitle className="text-[var(--learner-ink)]">
                  课程目录
                </DrawerTitle>
                <DrawerDescription className="line-clamp-2 text-[var(--learner-muted)]">
                  {course.title}
                </DrawerDescription>
              </DrawerHeader>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {outline}
              </div>
            </DrawerContent>
          </Drawer>
        </div>

        <nav
          aria-label="面包屑"
          className="hidden flex-wrap items-center gap-2 text-xs text-[var(--learner-muted)] lg:flex"
        >
          <Link href="/learn" className="hover:text-[var(--learner-ink)]">
            我的学习
          </Link>
          <span>/</span>
          <Link
            href={`/learn/courses/${courseId}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
            className="max-w-56 truncate hover:text-[var(--learner-ink)]"
          >
            {course.title}
          </Link>
          <span>/</span>
          <span
            aria-current="page"
            className="max-w-56 truncate text-[var(--learner-body)]"
          >
            {lesson.title}
          </span>
        </nav>

        {lesson.videoAssetId && !preview ? (
          <div className="mt-5 lg:mt-4">
            <HlsLessonPlayer
              key={lessonId}
              lessonId={lessonId}
              initialPosition={current.positionSeconds}
              onSavePosition={savePosition}
              onSyncError={handleSyncError}
            />
          </div>
        ) : null}
        {lesson.videoAssetId && preview ? (
          <div className="learner-page__surface-muted mt-5 p-4 text-sm text-[var(--learner-body)]">
            预览模式不发起播放授权，视频仅以目录展示。
          </div>
        ) : null}

        <article className="py-8 sm:py-10">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[var(--learner-accent)]">
              {current.chapterTitle}
            </span>
            <span className="text-[var(--learner-quiet)]">·</span>
            <span className="text-[var(--learner-muted)]">
              {lesson.isRequired ? '必修小节' : '选修小节'}
            </span>
          </div>
          <h1 className="mt-3 text-2xl leading-tight font-semibold break-words text-[var(--learner-ink)] sm:text-3xl">
            {lesson.title}
          </h1>
          {lesson.description ? (
            <p className="learner-page__reading-copy mt-4 break-words whitespace-pre-wrap">
              {lesson.description}
            </p>
          ) : (
            <p className="mt-4 text-sm text-[var(--learner-quiet)]">
              本小节暂无文字说明。
            </p>
          )}

          {preview ? (
            <div className="learner-page__surface-muted mt-6 p-4 text-sm text-[var(--learner-body)]">
              预览模式不写入学习进度。
            </div>
          ) : (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={
                  current.state === 'completed' || progressMutation.isPending
                }
                onClick={() =>
                  progressMutation.mutate({
                    completed: true,
                    positionSeconds: current.positionSeconds,
                  })
                }
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--learner-accent)] px-4 text-sm font-semibold text-[var(--primary-foreground)] transition hover:bg-[var(--learner-accent-hover)] disabled:bg-[var(--learner-success)] disabled:text-[#eef7f2]"
              >
                <Check className="size-4" />
                {current.state === 'completed' ? '已完成' : '标记为已完成'}
              </button>
              {current.state === 'completed' ? (
                <button
                  type="button"
                  onClick={() => setUncompleteOpen(true)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--learner-border)] px-4 text-sm font-semibold text-[var(--learner-ink)] hover:bg-[var(--learner-surface-raised)]"
                >
                  {m['learner.lesson.uncomplete']()}
                </button>
              ) : null}
              {current.completedAt ? (
                <span className="text-xs text-[var(--learner-muted)]">
                  完成于 {formatChinaDate(current.completedAt)}
                </span>
              ) : null}
            </div>
          )}
          {!preview && syncError ? (
            <div
              role="alert"
              className="learner-page__warning mt-4 flex flex-wrap items-center gap-3 p-3 text-sm text-[var(--learner-body)]"
            >
              <CircleAlert className="size-4 text-[var(--learner-accent)]" />
              <span className="min-w-0 flex-1 break-words">
                播放进度未同步：{syncError}
              </span>
              <button
                type="button"
                onClick={() =>
                  progressMutation.mutate({
                    positionSeconds: current.positionSeconds,
                  })
                }
                className="inline-flex items-center gap-1.5 font-semibold text-[var(--learner-ink)]"
              >
                <RotateCcw className="size-3.5" />
                重试
              </button>
            </div>
          ) : null}
        </article>

        {lesson.assignments.map((assignment) => (
          <div
            key={assignment.id}
            className="border-t border-[var(--learner-border-subtle)] py-8 sm:py-10"
          >
            <AssignmentWorkspace
              assignmentId={assignment.id}
              assignment={assignment}
              courseVersionId={lesson.courseVersionId}
              lessonId={lesson.id}
              readOnly={preview || !lesson.isCurrentCourseVersion}
              readOnlyMessage={
                !lesson.isCurrentCourseVersion
                  ? '该页面来自历史发布版本，仅供查看，不能新建提交。'
                  : undefined
              }
            />
            {!preview ? (
              <Link
                href={`/learn/assignments/${assignment.id}?courseVersionId=${encodeURIComponent(course.courseVersionId)}&lessonId=${encodeURIComponent(lesson.id)}`}
                className="mt-4 inline-flex text-sm font-semibold text-[var(--learner-link)] hover:text-[var(--learner-accent)]"
              >
                在独立页打开作业
              </Link>
            ) : null}
          </div>
        ))}

        <nav
          aria-label="小节导航"
          className="grid gap-3 border-t border-[var(--learner-border-subtle)] py-8 sm:grid-cols-2"
        >
          {current.previousLessonId ? (
            <Link
              href={`/learn/courses/${courseId}/lessons/${current.previousLessonId}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
              className="flex min-h-14 items-center gap-3 border border-[var(--learner-border)] px-4 text-sm text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)] hover:text-[var(--learner-ink)]"
            >
              <ArrowLeft className="size-4" />
              上一节
            </Link>
          ) : (
            <span
              className="flex min-h-14 items-center border border-[var(--learner-border-subtle)] px-4 text-sm text-[var(--learner-quiet)]"
              aria-disabled="true"
            >
              已是第一节
            </span>
          )}
          {current.nextLessonId ? (
            <Link
              href={`/learn/courses/${courseId}/lessons/${current.nextLessonId}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
              className="flex min-h-14 items-center justify-end gap-3 border border-[var(--learner-border)] px-4 text-sm text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)] hover:text-[var(--learner-ink)]"
            >
              下一节
              <ArrowRight className="size-4" />
            </Link>
          ) : (
            <span
              className="flex min-h-14 items-center justify-end border border-[var(--learner-border-subtle)] px-4 text-sm text-[var(--learner-quiet)]"
              aria-disabled="true"
            >
              已是最后一节
            </span>
          )}
        </nav>
      </div>

      <Dialog open={uncompleteOpen} onOpenChange={setUncompleteOpen}>
        <DialogContent className="learner-dialog">
          <DialogHeader>
            <DialogTitle>{m['learner.lesson.uncomplete_title']()}</DialogTitle>
            <DialogDescription>
              {m['learner.lesson.uncomplete_description']()}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setUncompleteOpen(false)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--learner-border)] px-4 text-sm text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)]"
            >
              {m['learner.common.cancel']()}
            </button>
            <button
              type="button"
              disabled={progressMutation.isPending}
              onClick={() => {
                setUncompleteOpen(false);
                progressMutation.mutate({
                  completed: false,
                  positionSeconds: current.positionSeconds,
                });
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[var(--learner-accent)] px-4 text-sm font-semibold text-[var(--primary-foreground)] hover:bg-[var(--learner-accent-hover)] disabled:pointer-events-none disabled:opacity-50"
            >
              {m['learner.common.confirm']()}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function LessonBlocked({
  title,
  description,
  courseId,
  courseVersionId,
}: {
  title: string;
  description: string;
  courseId: string;
  courseVersionId?: string;
}) {
  const courseSearch = courseVersionId
    ? `?courseVersionId=${encodeURIComponent(courseVersionId)}`
    : '';
  return (
    <main className="mx-auto w-[min(100%-2rem,720px)] py-14">
      <div className="learner-page__surface p-8">
        <h1 className="text-xl font-semibold break-words text-[var(--learner-ink)]">
          {title}
        </h1>
        <p className="mt-3 text-sm leading-6 break-words text-[var(--learner-body)]">
          {description}
        </p>
        <Link
          href={`/learn/courses/${courseId}${courseSearch}`}
          className="mt-5 inline-flex text-sm font-semibold text-[var(--learner-link)] hover:text-[var(--learner-accent)]"
        >
          返回课程记录
        </Link>
      </div>
    </main>
  );
}
