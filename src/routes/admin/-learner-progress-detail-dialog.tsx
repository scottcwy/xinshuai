import { useMemo } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';

import type { PageResult } from '@/lib/api-client';
import { adminTableLabels } from '@/components/admin/admin-labels';
import { AdminErrorState } from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import type {
  AdminLearnerLessonProgressItem,
  AdminLearnerProgress,
} from './-learner-progress-types';

export const LEARNER_PROGRESS_DETAIL_PAGE_SIZES = [2, 10, 20, 50] as const;

function formatWatchDate(value: string | null) {
  if (!value) return '未观看';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function lessonStatusBadge(item: AdminLearnerLessonProgressItem) {
  if (item.completed) return <Badge variant="default">已完成</Badge>;
  if (item.lastActivityAt) return <Badge variant="secondary">学习中</Badge>;
  return <Badge variant="outline">未观看</Badge>;
}

function watchProgressCell(item: AdminLearnerLessonProgressItem) {
  if (!item.lastActivityAt) {
    return <span className="text-muted-foreground text-sm">未观看</span>;
  }
  if (item.watchPercent === null || item.durationSeconds === null) {
    // 上报层约束：时长未知时 positionSeconds 只能为 0。
    return <span className="text-muted-foreground text-sm">0 秒 / 未知%</span>;
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Progress
        value={item.watchPercent}
        className="min-w-0 flex-1"
        aria-label={`观看进度 ${item.watchPercent}%`}
      />
      <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
        {item.positionSeconds} 秒 / {item.watchPercent}%
      </span>
    </div>
  );
}

export function LearnerProgressDetailDialog({
  open,
  onOpenChange,
  learner,
  page,
  onPageChange,
  pageSize,
  onPageSizeChange,
  detailQuery,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  learner: AdminLearnerProgress | null;
  page: number;
  onPageChange: (page: number) => void;
  pageSize: number;
  onPageSizeChange: (pageSize: number) => void;
  detailQuery: UseQueryResult<PageResult<AdminLearnerLessonProgressItem>>;
}) {
  const items = detailQuery.data?.items ?? [];
  // 当前页内按章节分组：每组章节标题只在组首行展示一次。
  const firstLessonIdByChapter = useMemo(() => {
    const seen = new Set<string>();
    const result = new Map<string, string>();
    for (const item of items) {
      if (seen.has(item.chapterId)) continue;
      seen.add(item.chapterId);
      result.set(item.chapterId, item.lessonId);
    }
    return result;
  }, [items]);

  const columns: Column<AdminLearnerLessonProgressItem>[] = useMemo(
    () => [
      {
        id: 'chapter',
        header: '章节',
        className: 'min-w-[140px]',
        cell: (item) =>
          firstLessonIdByChapter.get(item.chapterId) === item.lessonId ? (
            <span className="text-sm font-medium">{item.chapterTitle}</span>
          ) : null,
      },
      {
        id: 'lesson',
        header: '小节',
        className: 'min-w-[180px]',
        cell: (item) => (
          <div className="min-w-0">
            <p className="font-medium break-words">{item.title}</p>
            <p className="text-muted-foreground text-xs">
              {item.isRequired ? '必修' : '选修'}
            </p>
          </div>
        ),
      },
      {
        id: 'progress',
        header: '观看进度',
        className: 'min-w-[200px]',
        cell: watchProgressCell,
      },
      {
        id: 'status',
        header: '状态',
        cell: lessonStatusBadge,
      },
      {
        id: 'watchedAt',
        header: '最近观看时间',
        className: 'min-w-[160px] whitespace-nowrap',
        cell: (item) => formatWatchDate(item.lastActivityAt),
      },
    ],
    [firstLessonIdByChapter]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>观看进度明细</DialogTitle>
          <DialogDescription>
            {learner
              ? `${learner.learnerName}（${learner.learnerEmail}） · ${learner.courseTitle}`
              : '查看学员逐节观看进度'}
          </DialogDescription>
        </DialogHeader>
        {detailQuery.isPending && items.length === 0 && (
          <div
            className="space-y-3"
            role="status"
            aria-busy="true"
            aria-label="正在加载学员观看进度"
          >
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        )}
        {detailQuery.isError && (
          <AdminErrorState
            error={detailQuery.error}
            onRetry={() => detailQuery.refetch()}
            retrying={detailQuery.isFetching}
            title="观看进度暂时无法打开"
            compact
          />
        )}
        {detailQuery.isSuccess && (
          <DataTable
            columns={columns}
            data={items}
            total={detailQuery.data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            onPageChange={onPageChange}
            rowKey={(item) => item.lessonId}
            tableLabel={`${learner?.learnerName ?? '学员'}的观看进度`}
            loading={detailQuery.isFetching}
            labels={adminTableLabels}
            emptyText="该课程已发布快照中没有小节。"
            toolbar={
              <Select
                value={String(pageSize)}
                onValueChange={(value) => onPageSizeChange(Number(value))}
              >
                <SelectTrigger className="w-28" aria-label="每页条数">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEARNER_PROGRESS_DETAIL_PAGE_SIZES.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size} / 页
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
