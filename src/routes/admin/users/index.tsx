import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowUpRight, ShieldAlert } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import {
  apiGet,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { adminTableLabels } from '@/components/admin/admin-labels';
import {
  AdminErrorState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import {
  normalizeAdminRole,
  normalizeAdminUser,
  type AdminRole,
  type AdminUser,
} from '../-identity-types';

type User = AdminUser;

const PAGE_SIZE = 10;

type UserFilterValue = '' | 'true' | 'false';

interface UserFilters {
  isActive: UserFilterValue;
  emailVerified: UserFilterValue;
  roleId: string;
}

const EMPTY_FILTERS: UserFilters = {
  isActive: '',
  emailVerified: '',
  roleId: '',
};

function buildUsersQuery(page: number, search: string, filters: UserFilters) {
  const base = pageQuery('/api/admin/users', {
    page,
    pageSize: PAGE_SIZE,
    search,
  });
  const params = new URLSearchParams();
  if (filters.isActive) params.set('isActive', filters.isActive);
  if (filters.emailVerified) params.set('emailVerified', filters.emailVerified);
  if (filters.roleId) params.set('roleId', filters.roleId);
  const query = params.toString();
  return query ? `${base}&${query}` : base;
}

function UsersPage() {
  const permissionsQuery = useUserPermissions();
  const canReadRoles =
    permissionsQuery.data?.hasPermission('roles.read') ?? false;
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<UserFilters>(EMPTY_FILTERS);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const roleOptionsQuery = useQuery({
    queryKey: ['admin-user-role-filter-options'],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery('/api/admin/roles', { page, pageSize })
          ),
        100
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminRole),
      };
    },
    enabled: canReadRoles,
    retry: false,
  });

  function updateFilters(next: Partial<UserFilters>) {
    setFilters((current) => ({ ...current, ...next }));
    setPage(1);
  }

  function clearFilters() {
    setFilters(EMPTY_FILTERS);
    setPage(1);
  }

  const listQuery = useQuery({
    queryKey: ['admin-users', page, debouncedSearch, filters],
    queryFn: async () => {
      const result = await apiGet<PageResult<unknown>>(
        buildUsersQuery(page, debouncedSearch, filters)
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminUser),
      };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const columns: Column<User>[] = [
    {
      id: 'user',
      header: m['admin.users.user_col'](),
      cell: (user) => (
        <div className="flex items-center gap-3">
          <Avatar className="size-8">
            <AvatarImage src={user.image || undefined} />
            <AvatarFallback className="text-xs">
              {(user.name || user.email).charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="font-medium">{user.name || '—'}</span>
        </div>
      ),
    },
    {
      id: 'email',
      header: m['admin.users.email_col'](),
      cell: (user) => user.email,
    },
    {
      id: 'status',
      header: '状态',
      cell: (user) => (
        <div className="flex flex-wrap gap-1.5">
          <span className="text-sm">{user.isActive ? '启用中' : '已禁用'}</span>
          <span className="text-muted-foreground text-xs">
            {user.emailVerified ? '邮箱已验证' : '邮箱未验证'}
          </span>
        </div>
      ),
    },
    {
      id: 'roles',
      header: '管理角色',
      className: 'min-w-[150px] max-w-[260px]',
      cell: (user) => (
        <div className="flex flex-wrap gap-1">
          {user.roles.length > 0
            ? user.roles.map((role) => (
                <span
                  key={role.roleId}
                  className="text-muted-foreground max-w-full truncate text-xs"
                  title={role.roleTitle}
                >
                  {role.roleTitle}
                </span>
              ))
            : '—'}
        </div>
      ),
    },
    {
      id: 'createdAt',
      header: m['admin.users.joined_col'](),
      cell: (user) => (
        <span className="text-muted-foreground">
          {new Date(user.createdAt).toLocaleDateString('zh-CN')}
        </span>
      ),
    },
    {
      id: 'actions',
      header: m['admin.users.actions_col'](),
      enableHiding: false,
      className: 'w-[80px]',
      cell: (user) => (
        <Button
          variant="ghost"
          size="icon"
          className="size-11 sm:size-7"
          title={`查看 ${user.name || user.email} 的详情`}
          aria-label={`查看 ${user.name || user.email} 的详情`}
          render={
            <Link
              href={`/admin/users/${encodeURIComponent(user.id)}`}
              aria-label={`查看 ${user.name || user.email} 的详情`}
            />
          }
        >
          <ArrowUpRight className="size-4" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title={m['admin.users.title']()}
        description={m['admin.users.description']()}
      />

      <div className="bg-muted/20 flex items-start gap-3 rounded-lg border border-dashed p-4">
        <ShieldAlert className="text-muted-foreground mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium">用户身份与运营筛选</p>
          <p className="text-muted-foreground mt-1 text-sm leading-6">
            列表使用后端冻结的身份字段和白名单筛选；状态与角色管理请进入用户详情，
            标签不属于 V1 管理模型。
          </p>
        </div>
      </div>

      <div
        className="bg-card grid min-w-0 gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]"
        aria-label="用户筛选"
      >
        <div className="min-w-0 space-y-2">
          <label className="text-sm font-medium" htmlFor="user-status-filter">
            账户状态
          </label>
          <Select
            value={filters.isActive || 'all'}
            onValueChange={(value) =>
              updateFilters({
                isActive:
                  value == null || value === 'all'
                    ? ''
                    : (value as UserFilterValue),
              })
            }
          >
            <SelectTrigger id="user-status-filter" className="w-full">
              <SelectValue placeholder="全部状态" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              <SelectItem value="true">启用中</SelectItem>
              <SelectItem value="false">已禁用</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0 space-y-2">
          <label
            className="text-sm font-medium"
            htmlFor="user-verification-filter"
          >
            邮箱状态
          </label>
          <Select
            value={filters.emailVerified || 'all'}
            onValueChange={(value) =>
              updateFilters({
                emailVerified:
                  value == null || value === 'all'
                    ? ''
                    : (value as UserFilterValue),
              })
            }
          >
            <SelectTrigger id="user-verification-filter" className="w-full">
              <SelectValue placeholder="全部邮箱状态" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部邮箱状态</SelectItem>
              <SelectItem value="true">邮箱已验证</SelectItem>
              <SelectItem value="false">邮箱未验证</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {canReadRoles && roleOptionsQuery.isPending ? (
          <div className="space-y-2">
            <span className="text-sm font-medium">管理角色</span>
            <Skeleton className="h-9 w-full" />
          </div>
        ) : canReadRoles && roleOptionsQuery.isError ? (
          <AdminErrorState
            compact
            error={roleOptionsQuery.error}
            onRetry={() => roleOptionsQuery.refetch()}
            retrying={roleOptionsQuery.isFetching}
            title="角色筛选加载失败"
          />
        ) : canReadRoles ? (
          <div className="min-w-0 space-y-2">
            <label className="text-sm font-medium" htmlFor="user-role-filter">
              管理角色
            </label>
            <Select
              value={filters.roleId || 'all'}
              onValueChange={(value) =>
                updateFilters({
                  roleId: value == null || value === 'all' ? '' : value,
                })
              }
            >
              <SelectTrigger id="user-role-filter" className="w-full">
                <SelectValue placeholder="全部角色" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部角色</SelectItem>
                {(roleOptionsQuery.data?.items ?? []).map((role: AdminRole) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.title || role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="flex items-end">
          <Button
            className="w-full sm:w-auto"
            variant="outline"
            onClick={clearFilters}
            disabled={
              !filters.isActive && !filters.emailVerified && !filters.roleId
            }
          >
            清除筛选
          </Button>
        </div>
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
            rowKey={(user) => user.id}
            columnPreferenceKey="users"
            tableLabel="用户列表"
            emptyText={m['admin.users.no_users']()}
            search={search}
            onSearchChange={setSearch}
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
            labels={adminTableLabels}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export const Route = createFileRoute('/admin/users/')({
  component: UsersPage,
});
