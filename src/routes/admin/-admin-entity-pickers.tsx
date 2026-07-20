import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';

import {
  apiGet,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { AdminErrorState } from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import { normalizeAdminCourse, type AdminCourse } from './-course-types';
import { normalizeAdminUser, type AdminUser } from './-identity-types';

interface PickerBaseProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string | null;
  disabled?: boolean;
}

export function getAdminFieldError(field: {
  state: { meta: { isTouched: boolean; errors?: unknown[] } };
}): string | null {
  if (!field.state.meta.isTouched || !field.state.meta.errors?.length) {
    return null;
  }
  const first = field.state.meta.errors[0];
  if (typeof first === 'string') return first;
  if (first && typeof first === 'object' && 'message' in first) {
    return String((first as { message: unknown }).message);
  }
  return String(first);
}

function SearchLabel({ htmlFor }: { htmlFor: string }) {
  return (
    <Label htmlFor={htmlFor} className="text-muted-foreground text-xs">
      <Search className="mr-1 inline-block size-3.5" />
      搜索已有记录
    </Label>
  );
}

export function AdminUserSearchPicker({
  id,
  value,
  onChange,
  onBlur,
  error,
  disabled = false,
}: PickerBaseProps) {
  const permissionsQuery = useUserPermissions();
  const canReadUsers =
    permissionsQuery.data?.hasPermission('users.read') ?? false;
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const usersQuery = useQuery({
    queryKey: ['admin-entity-picker-users', debouncedSearch],
    queryFn: async () => {
      const result = await apiGet<PageResult<unknown>>(
        pageQuery('/api/admin/users', {
          page: 1,
          pageSize: 20,
          search: debouncedSearch,
        })
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminUser),
      };
    },
    enabled: canReadUsers,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const users = usersQuery.data?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <SearchLabel htmlFor={`${id}-search`} />
        <Input
          id={`${id}-search`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="按姓名或邮箱搜索"
          disabled={disabled || !canReadUsers}
          autoComplete="off"
        />
      </div>

      {permissionsQuery.isPending && (
        <Skeleton className="h-8 w-full" aria-label="正在检查用户选择权限" />
      )}
      {permissionsQuery.isError && (
        <AdminErrorState
          error={permissionsQuery.error}
          onRetry={() => permissionsQuery.refetch()}
          retrying={permissionsQuery.isFetching}
          title="用户选择权限加载失败"
          compact
        />
      )}
      {canReadUsers && usersQuery.isError && (
        <AdminErrorState
          error={usersQuery.error}
          onRetry={() => usersQuery.refetch()}
          retrying={usersQuery.isFetching}
          title="用户候选加载失败"
          compact
        />
      )}
      {canReadUsers && usersQuery.isPending && (
        <Skeleton className="h-8 w-full" aria-label="正在加载用户候选" />
      )}
      {canReadUsers && !usersQuery.isError && (
        <Select
          value={users.some((user) => user.id === value) ? value : undefined}
          onValueChange={(next) => {
            if (next) onChange(next);
          }}
          disabled={disabled || usersQuery.isPending}
        >
          <SelectTrigger id={`${id}-select`} className="w-full">
            <SelectValue placeholder="从已有用户中选择" />
          </SelectTrigger>
          <SelectContent>
            {users.length === 0 ? (
              <SelectItem value="__no_users__" disabled>
                暂无匹配用户
              </SelectItem>
            ) : (
              users.map((user) => (
                <SelectItem key={user.id} value={user.id}>
                  <span className="min-w-0 truncate">
                    {user.name || user.email || user.id}
                  </span>
                  <span className="text-muted-foreground max-w-[14rem] truncate font-mono text-xs">
                    {user.email || user.id}
                  </span>
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${id}-manual`}>用户 ID</Label>
          {value && (
            <Badge variant="outline" className="max-w-full font-mono text-xs">
              当前：{value}
            </Badge>
          )}
        </div>
        <Input
          id={`${id}-manual`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          placeholder="手动输入用户 ID"
          disabled={disabled}
          required
          className="font-mono text-xs"
          aria-invalid={Boolean(error)}
        />
        {error && <p className="text-destructive text-sm">{error}</p>}
        <p className="text-muted-foreground text-xs leading-5">
          保留手动输入用户 ID；候选列表只用于减少录入错误。
        </p>
      </div>
    </div>
  );
}

export function AdminCoursePicker({
  id,
  value,
  onChange,
  onBlur,
  error,
  disabled = false,
  restrictedOnly = false,
}: PickerBaseProps & { restrictedOnly?: boolean }) {
  const permissionsQuery = useUserPermissions();
  const canReadCourses =
    permissionsQuery.data?.hasPermission('courses.read') ?? false;
  const [search, setSearch] = useState('');

  const coursesQuery = useQuery({
    queryKey: ['admin-entity-picker-courses', restrictedOnly],
    queryFn: () =>
      fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery('/api/admin/courses', { page, pageSize })
          ),
        100
      ).then((result) => ({
        ...result,
        items: result.items.map(normalizeAdminCourse),
      })),
    enabled: canReadCourses,
    retry: false,
  });

  const courses = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return (coursesQuery.data?.items ?? []).filter((course) => {
      if (
        restrictedOnly &&
        (course.accessPolicy !== 'restricted' || !course.isPublished)
      ) {
        return false;
      }
      if (!normalizedSearch) return true;
      return (
        course.title.toLowerCase().includes(normalizedSearch) ||
        course.id.toLowerCase().includes(normalizedSearch)
      );
    });
  }, [coursesQuery.data?.items, restrictedOnly, search]);

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <SearchLabel htmlFor={`${id}-search`} />
        <Input
          id={`${id}-search`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="按课程名称或 ID 搜索"
          disabled={disabled || !canReadCourses}
          autoComplete="off"
        />
      </div>

      {permissionsQuery.isPending && (
        <Skeleton className="h-8 w-full" aria-label="正在检查课程选择权限" />
      )}
      {permissionsQuery.isError && (
        <AdminErrorState
          error={permissionsQuery.error}
          onRetry={() => permissionsQuery.refetch()}
          retrying={permissionsQuery.isFetching}
          title="课程选择权限加载失败"
          compact
        />
      )}
      {canReadCourses && coursesQuery.isError && (
        <AdminErrorState
          error={coursesQuery.error}
          onRetry={() => coursesQuery.refetch()}
          retrying={coursesQuery.isFetching}
          title="课程候选加载失败"
          compact
        />
      )}
      {canReadCourses && coursesQuery.isPending && (
        <Skeleton className="h-8 w-full" aria-label="正在加载课程候选" />
      )}
      {canReadCourses && !coursesQuery.isError && (
        <Select
          value={
            courses.some((course) => course.id === value) ? value : undefined
          }
          onValueChange={(next) => {
            if (next) onChange(next);
          }}
          disabled={disabled || coursesQuery.isPending}
        >
          <SelectTrigger id={`${id}-select`} className="w-full">
            <SelectValue placeholder="从已有课程中选择" />
          </SelectTrigger>
          <SelectContent>
            {courses.length === 0 ? (
              <SelectItem value="__no_courses__" disabled>
                暂无匹配课程
              </SelectItem>
            ) : (
              courses.map((course) => (
                <SelectItem key={course.id} value={course.id}>
                  <span className="min-w-0 truncate">{course.title}</span>
                  <span className="text-muted-foreground font-mono text-xs">
                    {course.id}
                  </span>
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${id}-manual`}>课程 ID</Label>
          {restrictedOnly && (
            <Badge variant="outline">仅已发布 restricted</Badge>
          )}
        </div>
        <Input
          id={`${id}-manual`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          placeholder="手动输入课程 ID"
          disabled={disabled}
          required
          className="font-mono text-xs"
          aria-invalid={Boolean(error)}
        />
        {error && <p className="text-destructive text-sm">{error}</p>}
        <p className="text-muted-foreground text-xs leading-5">
          保留手动输入课程
          ID；订单接口仍由后端校验课程存在、发布状态和访问策略。
        </p>
      </div>
    </div>
  );
}
