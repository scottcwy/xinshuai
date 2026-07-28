import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { z } from 'zod';

import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoadingState,
} from '@/components/admin/admin-state';
import { TextField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

import type { AdminChapter, AdminLesson } from '../-course-types';
import {
  mutationError,
  type DashboardForm,
  type DashboardMutation,
} from './-course-detail-shared';

export const chapterSchema = z.object({
  title: z.string().trim().min(1, '请输入章节标题'),
  sortOrder: z
    .string()
    .trim()
    .regex(/^-?\d+$/, '排序必须是整数'),
});

export type ChapterFormValues = z.infer<typeof chapterSchema>;

export const emptyChapterForm: ChapterFormValues = {
  title: '',
  sortOrder: '0',
};

export type ChapterForm = DashboardForm<
  ChapterFormValues,
  typeof chapterSchema
>;

export type ChapterWithLessons = AdminChapter & {
  lessons: AdminLesson[];
  lessonQuery: UseQueryResult<AdminLesson[], Error> | undefined;
};

export function ChaptersCard({
  canWrite,
  form,
  mutation,
  onReload,
  chaptersQuery,
  chapters,
  onOpenLesson,
}: {
  canWrite: boolean;
  form: ChapterForm;
  mutation: DashboardMutation<{ title: string; sortOrder: number }>;
  onReload: () => void;
  chaptersQuery: UseQueryResult<AdminChapter[], Error>;
  chapters: ChapterWithLessons[];
  onOpenLesson: (chapter: AdminChapter) => void;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base">章节与小节</CardTitle>
          <CardDescription>
            章节和小节当前支持新增；视频只记录已有 assetId，不在此页面上传。
          </CardDescription>
        </div>
        {canWrite && (
          <ChapterCreateForm
            form={form}
            mutation={mutation}
            onReload={onReload}
          />
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {chaptersQuery.isPending && <AdminLoadingState label="正在加载章节" />}
        {chaptersQuery.isError && (
          <AdminErrorState
            compact
            error={chaptersQuery.error}
            onRetry={() => chaptersQuery.refetch()}
            retrying={chaptersQuery.isFetching}
          />
        )}
        {chaptersQuery.isSuccess && chapters.length === 0 && (
          <AdminEmptyState
            title="暂无章节"
            description="课程至少需要一个章节和一个小节才能发布。"
          />
        )}
        {chapters.map((chapter) => (
          <div key={chapter.id} className="min-w-0 rounded-lg border p-4">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-medium break-words">{chapter.title}</h3>
                <p className="text-muted-foreground mt-1 font-mono text-xs break-all">
                  {chapter.id}
                </p>
              </div>
              {canWrite && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenLesson(chapter)}
                >
                  <Plus data-icon="inline-start" />
                  新增小节
                </Button>
              )}
            </div>
            {chapter.lessonQuery?.isPending && (
              <div className="mt-4 space-y-2" role="status" aria-busy="true">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )}
            {chapter.lessonQuery?.isError && (
              <div className="mt-4">
                <AdminErrorState
                  compact
                  error={chapter.lessonQuery.error}
                  onRetry={() => chapter.lessonQuery?.refetch()}
                  retrying={chapter.lessonQuery.isFetching}
                  title="加载小节失败"
                />
              </div>
            )}
            {chapter.lessonQuery?.isSuccess && chapter.lessons.length === 0 && (
              <p className="text-muted-foreground mt-4 text-sm">暂无小节。</p>
            )}
            {chapter.lessonQuery?.isSuccess && chapter.lessons.length > 0 && (
              <div className="mt-4 flex flex-col gap-2">
                {chapter.lessons.map((lesson) => (
                  <div
                    key={lesson.id}
                    className="bg-muted/20 flex min-w-0 flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-medium break-words">{lesson.title}</p>
                      <p className="text-muted-foreground mt-1 text-sm break-words">
                        {lesson.description || '暂无描述'}
                      </p>
                    </div>
                    <dl className="grid min-w-0 shrink-0 gap-1 text-xs sm:text-right">
                      <div>
                        <dt className="text-muted-foreground inline">
                          视频：{' '}
                        </dt>
                        <dd className="inline font-mono break-all">
                          {lesson.videoAssetId || '无'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground inline">
                          作业：{' '}
                        </dt>
                        <dd className="inline font-mono break-all">
                          {lesson.assignmentId || '无'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground inline">
                          必修：{' '}
                        </dt>
                        <dd className="inline">
                          {lesson.isRequired ? '是' : '否'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ChapterCreateForm({
  form,
  mutation,
  onReload,
}: {
  form: ChapterForm;
  mutation: DashboardMutation<{ title: string; sortOrder: number }>;
  onReload: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) setOpen(next);
      }}
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          mutation.reset();
          form.reset();
          setOpen(true);
        }}
      >
        <Plus data-icon="inline-start" />
        新增章节
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新增章节</DialogTitle>
          <DialogDescription>
            章节创建后可继续新增小节，暂不支持编辑或删除章节。
          </DialogDescription>
        </DialogHeader>
        {mutation.error &&
          mutationError(
            mutation.error,
            '章节创建失败',
            () => mutation.variables && mutation.mutate(mutation.variables),
            () => {
              mutation.reset();
              onReload();
            },
            mutation.isPending
          )}
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void form.handleSubmit();
          }}
        >
          <form.Field name="title">
            {(field) => (
              <TextField
                field={field}
                label="章节标题"
                required
                disabled={mutation.isPending}
              />
            )}
          </form.Field>
          <form.Field name="sortOrder">
            {(field) => (
              <TextField
                field={field}
                label="排序"
                type="number"
                disabled={mutation.isPending}
              />
            )}
          </form.Field>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? '保存中' : '保存章节'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
