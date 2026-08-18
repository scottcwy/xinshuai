import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import {
  apiGet,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { adminTableLabels } from '@/components/admin/admin-labels';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { LearnerProgressDetailDialog } from './-learner-progress-detail-dialog';
import type {
  AdminLearnerLessonProgressItem,
  AdminLearnerProgress,
  AdminLearnerProgressStatus,
} from './-learner-progress-types';

const PAGE_SIZE = 20;
const DETAIL_PAGE_SIZE = 20;
const COURSE_PAGE_SIZE = 100;

interface CourseOption {
  id: string;
  title: string;
  publishedVersionId: string | null;
}

const STATUS_OPTIONS: Array<{
  value: AdminLearnerProgressStatus | 'all';
  label: string;
}> = [
  { value: 'all', label: '全部状态' },
  { value: 'not_started', label: '未开始' },
  { value: 'learning', label: '学习中' },
  { value: 'completed', label: '已完成' },
  { value: 'review_pending', label: '作业待批改' },
];

function buildProgressQuery(input: {
  courseId: string;
  page: number;
  search: string;
  status: AdminLearnerProgressStatus | 'all';
}) {
  const params = new URLSearchParams({
    courseId: input.courseId,
    page: String(input.page),
    pageSize: String(PAGE_SIZE),
  });
  if (input.search.trim()) params.set('search', input.search.trim());
  if (input.status !== 'all') params.set('status', input.status);
  return `/api/admin/learner-progress?${params}`;
}

function formatDate(value: string | null) {
  if (!value) return '尚无学习活动';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function statusBadge(status: AdminLearnerProgressStatus) {
  const config = {
    not_started: { label: '未开始', variant: 'outline' as const },
    learning: { label: '学习中', variant: 'secondary' as const },
    completed: { label: '已完成', variant: 'default' as const },
    review_pending: {
      label: '作业待批改',
      variant: 'destructive' as const,
    },
  }[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
}

function courseProgressCell(item: AdminLearnerProgress) {
  if (item.courseWatchPercent === null) {
    return <span className="text-muted-foreground text-sm">—</span>;
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Progress
        value={item.courseWatchPercent}
        className="min-w-0 flex-1"
        aria-label={`课程总进度 ${item.courseWatchPercent}%`}
      />
      <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
        {item.courseWatchPercent}%
      </span>
    </div>
  );
}

function LearnerProgressPage() {
  const [courseId, setCourseId] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AdminLearnerProgressStatus | 'all'>(
    'all'
  );

  const coursesQuery = useQuery({
    queryKey: ['admin-courses', 'learner-progress-options'],
    queryFn: () =>
      fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<CourseOption>>(
            pageQuery('/api/admin/courses', { page, pageSize })
          ),
        COURSE_PAGE_SIZE
      ),
    retry: false,
  });
  const publishedCourses = useMemo(
    () =>
      (coursesQuery.data?.items ?? []).filter(
        (item) => item.publishedVersionId
      ),
    [coursesQuery.data?.items]
  );

  const progressQuery = useQuery({
    queryKey: ['admin-learner-progress', courseId, page, search, status],
    queryFn: () =>
      apiGet<PageResult<AdminLearnerProgress>>(
        buildProgressQuery({ courseId, page, search, status })
      ),
    enabled: Boolean(courseId),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const [detailLearner, setDetailLearner] =
    useState<AdminLearnerProgress | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [detailPageSize, setDetailPageSize] = useState(DETAIL_PAGE_SIZE);

  const detailQuery = useQuery({
    queryKey: [
      'admin-learner-lesson-progress',
      detailLearner?.userId,
      detailLearner?.courseId,
      detailPage,
      detailPageSize,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        courseId: detailLearner!.courseId,
        page: String(detailPage),
        pageSize: String(detailPageSize),
      });
      return apiGet<PageResult<AdminLearnerLessonProgressItem>>(
        `/api/admin/learner-progress/${encodeURIComponent(detailLearner!.userId)}?${params}`
      );
    },
    enabled: Boolean(detailLearner),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const columns: Column<AdminLearnerProgress>[] = [
    {
      id: 'learner',
      header: '学员',
      className: 'min-w-[210px]',
      cell: (item) => (
        <div className="min-w-0">
          <p className="font-medium break-words">{item.learnerName}</p>
          <p className="text-muted-foreground text-xs break-all">
            {item.learnerEmail}
          </p>
        </div>
      ),
    },
    {
      id: 'courseProgress',
      header: '课程进度',
      className: 'min-w-[200px]',
      cell: courseProgressCell,
    },
    {
      id: 'status',
      header: '状态 / 最近活动',
      className: 'min-w-[200px]',
      cell: (item) => (
        <div className="flex flex-col items-start gap-1">
          {statusBadge(item.status)}
          <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
            {formatDate(item.lastActivityAt)}
          </span>
        </div>
      ),
    },
    {
      id: 'lessons',
      header: '必修小节',
      className: 'min-w-[120px] tabular-nums',
      cell: (item) =>
        `${item.completedRequiredLessons} / ${item.requiredLessons}`,
    },
    {
      id: 'pendingAssignments',
      header: '待批改作业',
      className: 'min-w-[110px] tabular-nums',
      cell: (item) => item.pendingAssignments,
    },
    {
      id: 'accessState',
      header: '访问状态',
      cell: (item) => (
        <Badge
          variant={item.accessState === 'available' ? 'outline' : 'secondary'}
        >
          {item.accessState === 'available' ? '可学习' : '仅历史'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[96px]',
      cell: (item) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setDetailLearner(item);
            setDetailPage(1);
            setDetailPageSize(DETAIL_PAGE_SIZE);
          }}
        >
          查看详情
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="学员进度"
        description="按已发布课程查看必修小节完成度、作业待批改状态和最近学习活动。"
      />

      {coursesQuery.isError && (
        <AdminErrorState
          error={coursesQuery.error}
          onRetry={() => coursesQuery.refetch()}
          retrying={coursesQuery.isFetching}
        />
      )}
      {coursesQuery.isSuccess && publishedCourses.length === 0 && (
        <AdminEmptyState
          title="暂无已发布版本的课程"
          description="课程首次发布后，学员进度会按该发布快照统计。"
        />
      )}
      {!coursesQuery.isError && publishedCourses.length > 0 && (
        <Card>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                value={courseId || undefined}
                onValueChange={(value) => {
                  setCourseId(value ?? '');
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full sm:w-64" aria-label="课程筛选">
                  <SelectValue placeholder="选择课程" />
                </SelectTrigger>
                <SelectContent>
                  {publishedCourses.map((course) => (
                    <SelectItem key={course.id} value={course.id}>
                      {course.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={status}
                items={STATUS_OPTIONS}
                onValueChange={(value) => {
                  setStatus(
                    (value ?? 'all') as AdminLearnerProgressStatus | 'all'
                  );
                  setPage(1);
                }}
              >
                <SelectTrigger
                  className="w-full sm:w-40"
                  aria-label="进度状态筛选"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {courseId ? (
              <DataTable
                columns={columns}
                data={progressQuery.data?.items ?? []}
                total={progressQuery.data?.total ?? 0}
                page={page}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
                search={search}
                onSearchChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                searchPlaceholder="搜索学员姓名或邮箱"
                rowKey={(item) => `${item.courseId}:${item.userId}`}
                columnPreferenceKey="learner-progress"
                tableLabel="学员课程进度"
                emptyText="当前筛选下没有学员进度。"
                labels={adminTableLabels}
                onRefresh={() => progressQuery.refetch()}
                loading={progressQuery.isFetching}
                error={progressQuery.error}
              />
            ) : (
              <AdminEmptyState
                title="请选择课程"
                description="先选择一门课程，即可查看该课程学员的学习进度。"
              />
            )}
          </CardContent>
        </Card>
      )}

      <LearnerProgressDetailDialog
        open={detailLearner !== null}
        onOpenChange={(open) => {
          if (!open) setDetailLearner(null);
        }}
        learner={detailLearner}
        page={detailPage}
        onPageChange={setDetailPage}
        pageSize={detailPageSize}
        onPageSizeChange={(nextPageSize) => {
          setDetailPageSize(nextPageSize);
          setDetailPage(1);
        }}
        detailQuery={detailQuery}
      />
    </div>
  );
}

export const Route = createFileRoute('/admin/learner-progress')({
  component: LearnerProgressPage,
});
