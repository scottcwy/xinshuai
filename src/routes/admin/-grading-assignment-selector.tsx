import type { Dispatch, SetStateAction } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';

import { Link } from '@/core/i18n/navigation';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminForbiddenState,
} from '@/components/admin/admin-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import type { AdminCourse, AdminCourseAssignment } from './-course-types';
import type { GradingPermissionsQuery, StatusFilter } from './-grading-shared';

export function GradingAssignmentSelector({
  permissionsQuery,
  canReadSubmissions,
  canReadCourses,
  canReadAssignments,
  canUseSelectors,
  coursesQuery,
  assignmentsQuery,
  selectedCourseId,
  setSelectedCourseId,
  selectedAssignmentId,
  setSelectedAssignmentId,
  setStatusFilter,
  setSubmissionsPage,
  courses,
  courseAssignments,
}: {
  permissionsQuery: GradingPermissionsQuery;
  canReadSubmissions: boolean;
  canReadCourses: boolean;
  canReadAssignments: boolean;
  canUseSelectors: boolean;
  coursesQuery: UseQueryResult<{ items: AdminCourse[]; total: number }>;
  assignmentsQuery: UseQueryResult<{
    items: AdminCourseAssignment[];
    total: number;
  }>;
  selectedCourseId: string | null;
  setSelectedCourseId: Dispatch<SetStateAction<string | null>>;
  selectedAssignmentId: string | null;
  setSelectedAssignmentId: Dispatch<SetStateAction<string | null>>;
  setStatusFilter: Dispatch<SetStateAction<StatusFilter>>;
  setSubmissionsPage: Dispatch<SetStateAction<number>>;
  courses: AdminCourse[];
  courseAssignments: AdminCourseAssignment[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">选择课程与作业</CardTitle>
      </CardHeader>
      <CardContent>
        {permissionsQuery.isPending && (
          <Skeleton className="h-9 w-full max-w-sm" />
        )}
        {permissionsQuery.isError && (
          <AdminErrorState
            error={permissionsQuery.error}
            onRetry={() => permissionsQuery.refetch()}
            retrying={permissionsQuery.isFetching}
            title="加载批改权限失败"
            compact
          />
        )}
        {!permissionsQuery.isPending &&
          !permissionsQuery.isError &&
          !canReadSubmissions && (
            <AdminForbiddenState
              compact
              title="无提交读取权限"
              description="当前账号没有读取提交和批改历史的权限。"
            />
          )}
        {canReadSubmissions &&
          permissionsQuery.isSuccess &&
          !canReadCourses && (
            <AdminForbiddenState
              compact
              title="无课程读取权限"
              description="批改选择器需要读取当前账号可管理的课程范围。"
            />
          )}
        {canReadSubmissions &&
          permissionsQuery.isSuccess &&
          canReadCourses &&
          !canReadAssignments && (
            <AdminForbiddenState
              compact
              title="无作业读取权限"
              description="当前账号无法读取课程作业列表，不能进入批改选择器。"
            />
          )}
        {canUseSelectors && (
          <>
            {coursesQuery.isPending && (
              <Skeleton className="h-9 w-full max-w-sm" />
            )}
            {coursesQuery.isError && (
              <AdminErrorState
                error={coursesQuery.error}
                onRetry={() => coursesQuery.refetch()}
                retrying={coursesQuery.isFetching}
                title="加载课程列表失败"
                compact
              />
            )}
            {coursesQuery.isSuccess && courses.length === 0 && (
              <AdminEmptyState
                title="暂无可批改的课程"
                description="当前账号名下没有可管理的课程。"
              />
            )}
            {coursesQuery.isSuccess && courses.length > 0 && (
              <div className="mb-4 space-y-2">
                <Label htmlFor="grading-course-select">课程</Label>
                <Select
                  value={selectedCourseId ?? 'none'}
                  items={[
                    { value: 'none', label: '请选择课程…' },
                    ...courses.map((course) => ({
                      value: course.id,
                      label: course.title || '未命名课程',
                    })),
                  ]}
                  onValueChange={(value) => {
                    setSelectedCourseId(value === 'none' ? null : value);
                    setSelectedAssignmentId(null);
                    setStatusFilter('all');
                    setSubmissionsPage(1);
                  }}
                >
                  <SelectTrigger
                    id="grading-course-select"
                    className="w-full max-w-sm"
                  >
                    <SelectValue placeholder="请选择课程" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">请选择课程…</SelectItem>
                    {courses.map((course) => (
                      <SelectItem key={course.id} value={course.id}>
                        {course.title || '未命名课程'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {selectedCourseId && assignmentsQuery.isPending && (
              <Skeleton className="h-9 w-full max-w-sm" />
            )}
            {selectedCourseId && assignmentsQuery.isError && (
              <AdminErrorState
                error={assignmentsQuery.error}
                onRetry={() => assignmentsQuery.refetch()}
                retrying={assignmentsQuery.isFetching}
                title="加载课程作业失败"
                compact
              />
            )}
            {selectedCourseId &&
              assignmentsQuery.isSuccess &&
              courseAssignments.length === 0 && (
                <AdminEmptyState
                  title="该课程暂无可批改作业"
                  description="当前课程还没有创建作业，可以先去作业管理页创建。"
                  action={
                    <Button
                      variant="outline"
                      render={
                        <Link
                          href={`/admin/courses/${encodeURIComponent(selectedCourseId)}/assignments`}
                        />
                      }
                    >
                      去创建作业
                    </Button>
                  }
                />
              )}
            {selectedCourseId &&
              assignmentsQuery.isSuccess &&
              courseAssignments.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="grading-assignment-select">课程作业</Label>
                  <Select
                    value={selectedAssignmentId ?? 'none'}
                    items={[
                      { value: 'none', label: '请选择作业…' },
                      ...courseAssignments.map((assignment) => ({
                        value: assignment.id,
                        label: `${assignment.name || '未命名作业'} · ${assignment.isPublished ? '已发布' : '未发布'}`,
                      })),
                    ]}
                    onValueChange={(value) => {
                      setSelectedAssignmentId(value === 'none' ? null : value);
                      setStatusFilter('all');
                      setSubmissionsPage(1);
                    }}
                  >
                    <SelectTrigger
                      id="grading-assignment-select"
                      className="w-full max-w-sm"
                    >
                      <SelectValue placeholder="请选择要批改的作业" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">请选择作业…</SelectItem>
                      {courseAssignments.map((assignment) => (
                        <SelectItem key={assignment.id} value={assignment.id}>
                          {assignment.name || '未命名作业'} ·{' '}
                          {assignment.isPublished ? '已发布' : '未发布'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
