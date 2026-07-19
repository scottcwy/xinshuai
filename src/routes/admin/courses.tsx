import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { Link } from '@/core/i18n/navigation';
import { apiGet, pageQuery, type PageResult } from '@/lib/api-client';
import { AdminPageHeader } from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

import type { AdminCourse } from './-course-types';

const PAGE_SIZE = 10;

function CoursesPage() {
  const [page, setPage] = useState(1);

  const listQuery = useQuery({
    queryKey: ['admin-courses', page],
    queryFn: () =>
      apiGet<PageResult<AdminCourse>>(
        pageQuery('/api/admin/courses', { page, pageSize: PAGE_SIZE })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const columns: Column<AdminCourse>[] = [
    {
      id: 'course',
      header: '课程',
      cell: (course) => (
        <div className="max-w-[360px] min-w-[220px]">
          <Link
            href={`/admin/courses/${encodeURIComponent(course.id)}`}
            className="font-medium hover:underline"
          >
            {course.title}
          </Link>
          {course.excerpt && (
            <p className="text-muted-foreground mt-1 truncate text-xs">
              {course.excerpt}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'category',
      header: '分类',
      cell: (course) => course.category || '—',
    },
    {
      id: 'accessPolicy',
      header: '访问策略',
      cell: (course) => (
        <Badge variant="outline">
          {course.access_policy === 'free' ? '免费' : '受限'}
        </Badge>
      ),
    },
    {
      id: 'accessDays',
      header: '资格天数',
      cell: (course) =>
        course.access_policy === 'restricted' && course.access_days != null
          ? `${course.access_days} 天`
          : '不限制',
    },
    {
      id: 'status',
      header: '状态',
      cell: (course) => (
        <Badge variant={course.is_published ? 'default' : 'secondary'}>
          {course.is_published ? '已发布' : '草稿'}
        </Badge>
      ),
    },
    {
      id: 'sortOrder',
      header: '排序',
      cell: (course) => course.sort_order,
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title="课程管理"
        description="查看课程草稿、访问策略、发布状态和排序；结构编排将在详情契约接入后开放。"
      />

      <div className="bg-muted/20 rounded-lg border border-dashed p-4 text-sm">
        <p className="font-medium">课程列表已接入</p>
        <p className="text-muted-foreground mt-1 leading-6">
          当前只读取 API.md
          已冻结的课程字段；章节、小节、作业、视频和教师绑定需要课程详情字段契约。
        </p>
      </div>

      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            total={listQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(course) => course.id}
            columnPreferenceKey="courses"
            tableLabel="课程列表"
            emptyText="当前没有课程。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export const Route = createFileRoute('/admin/courses')({
  component: CoursesPage,
});
