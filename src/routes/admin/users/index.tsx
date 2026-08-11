import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowUpRight, Copy, LockKeyhole, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { Link } from '@/core/i18n/navigation';
import {
  apiGet,
  apiPost,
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
import { TextField } from '@/components/form-field';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import type { DashboardForm } from '../courses/-course-detail-shared';

type User = AdminUser;

const PAGE_SIZE = 10;

const createUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, '姓名不能为空')
      .max(100, '姓名不能超过100个字符')
      .refine(
        (value) =>
          !/\x00-\x1F\x7F/.test(value) && !/<\/?[a-zA-Z][^>]*>/.test(value),
        '姓名包含无效字符或HTML标签'
      ),
    email: z
      .string()
      .trim()
      .email('邮箱格式不正确')
      .max(254, '邮箱不能超过254个字符'),
    password: z.string().min(8, '密码至少需要8个字符'),
    confirmPassword: z.string().min(1, '请再次输入密码'),
    currentPassword: z.string().min(1, '请输入当前密码'),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: '两次输入的密码不一致',
    path: ['confirmPassword'],
  });

type CreateUserFormValues = z.infer<typeof createUserSchema>;
type CreateUserForm = DashboardForm<
  CreateUserFormValues,
  typeof createUserSchema
>;

const EMPTY_CREATE_USER_FORM: CreateUserFormValues = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  currentPassword: '',
};

function CreateUserFormFields({
  form,
  disabled,
}: {
  form: CreateUserForm;
  disabled: boolean;
}) {
  return (
    <>
      <form.Field name="name">
        {(field) => (
          <TextField
            field={field}
            label="姓名"
            autoComplete="name"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="email">
        {(field) => (
          <TextField
            field={field}
            label="邮箱"
            type="email"
            autoComplete="email"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="password">
        {(field) => (
          <TextField
            field={field}
            label="密码"
            type="password"
            autoComplete="new-password"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="confirmPassword">
        {(field) => (
          <TextField
            field={field}
            label="确认密码"
            type="password"
            autoComplete="new-password"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="currentPassword">
        {(field) => (
          <TextField
            field={field}
            label="当前密码"
            type="password"
            autoComplete="new-password"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
    </>
  );
}

function CredentialValue({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-sm">{label}</span>
        <Button type="button" variant="ghost" size="sm" onClick={onCopy}>
          <Copy className="size-3.5" />
          复制
        </Button>
      </div>
      <code className="bg-muted block w-full rounded-md border px-3 py-2 text-sm break-all">
        {value}
      </code>
    </div>
  );
}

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
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canReadRoles =
    permissionsQuery.data?.hasPermission('roles.read') ?? false;
  const canWriteUsers =
    permissionsQuery.data?.hasPermission('users.write') ?? false;
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<UserFilters>(EMPTY_FILTERS);
  const [createOpen, setCreateOpen] = useState(false);
  const clipboardClearTimerRef = useRef<number | undefined>(undefined);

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

  const createForm = useForm({
    defaultValues: EMPTY_CREATE_USER_FORM,
    validators: { onSubmit: createUserSchema },
    onSubmit: async ({ value }) => {
      await createUserMutation.mutateAsync({
        name: value.name,
        email: value.email,
        password: value.password,
        currentPassword: value.currentPassword,
      });
    },
  });

  const createUserMutation = useMutation({
    mutationFn: (input: {
      name: string;
      email: string;
      password: string;
      currentPassword: string;
    }) => apiPost<unknown>('/api/admin/users', input),
    onSuccess: () => {
      toast.success('账号已创建');
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  function scheduleClipboardClear() {
    if (clipboardClearTimerRef.current !== undefined) {
      window.clearTimeout(clipboardClearTimerRef.current);
    }
    clipboardClearTimerRef.current = window.setTimeout(() => {
      // 尽力清理系统剪贴板，避免明文凭据长期残留；清理失败可接受。
      void navigator.clipboard.writeText('').catch(() => {});
      clipboardClearTimerRef.current = undefined;
    }, 20_000);
  }

  function copyCredential(value: string, label: string) {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        toast.success(`${label}已复制`);
        scheduleClipboardClear();
      })
      .catch(() => {
        toast.error('复制失败，请手动复制');
      });
  }

  function openCreateDialog() {
    if (!canWriteUsers) return;
    createUserMutation.reset();
    createForm.reset();
    setCreateOpen(true);
  }

  function closeCreateDialog() {
    if (createUserMutation.isPending) return;
    if (clipboardClearTimerRef.current !== undefined) {
      window.clearTimeout(clipboardClearTimerRef.current);
      clipboardClearTimerRef.current = undefined;
    }
    void navigator.clipboard.writeText('').catch(() => {});
    createUserMutation.reset();
    createForm.reset();
    setCreateOpen(false);
  }

  function retryCreateUser() {
    if (createUserMutation.variables) {
      createUserMutation.mutate(createUserMutation.variables);
    }
  }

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
        action={
          canWriteUsers ? (
            <Button onClick={openCreateDialog}>
              <UserPlus className="size-4" />
              新建账号
            </Button>
          ) : undefined
        }
      />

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

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateDialog();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建账号</DialogTitle>
            <DialogDescription>
              创建一个立即可用邮箱登录的学员账号。新账号默认启用、邮箱已验证，不分配任何管理角色；密码只展示一次，请立即复制保存。
            </DialogDescription>
          </DialogHeader>
          {createUserMutation.error && (
            <AdminErrorState
              error={createUserMutation.error}
              onRetry={retryCreateUser}
              retrying={createUserMutation.isPending}
              title="创建失败"
              compact
            />
          )}
          {createUserMutation.isSuccess ? (
            <div className="space-y-4">
              <div className="bg-muted/50 rounded-md border p-3 text-xs leading-5">
                账号已创建。凭据只在此展示一次，关闭后无法再次查看密码。
              </div>
              <CredentialValue
                label="邮箱"
                value={createForm.state.values.email.trim()}
                onCopy={() =>
                  copyCredential(createForm.state.values.email.trim(), '邮箱')
                }
              />
              <CredentialValue
                label="密码"
                value={createForm.state.values.password}
                onCopy={() =>
                  copyCredential(createForm.state.values.password, '密码')
                }
              />
              <CredentialValue
                label="登录地址"
                value={`${window.location.origin}/sign-in`}
                onCopy={() =>
                  copyCredential(
                    `${window.location.origin}/sign-in`,
                    '登录地址'
                  )
                }
              />
              <DialogFooter>
                <Button type="button" onClick={closeCreateDialog}>
                  完成
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void createForm.handleSubmit();
              }}
            >
              <CreateUserFormFields
                form={createForm}
                disabled={createUserMutation.isPending}
              />
              <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-md border p-3 text-xs leading-5">
                <LockKeyhole className="text-destructive mt-0.5 size-4 shrink-0" />
                <span>
                  创建账号是高风险操作：需要当次输入当前密码，同一操作人每小时最多创建
                  10 个账号；新账号不分配任何管理角色。
                </span>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeCreateDialog}
                  disabled={createUserMutation.isPending}
                >
                  取消
                </Button>
                <Button type="submit" disabled={createUserMutation.isPending}>
                  {createUserMutation.isPending ? '创建中' : '创建账号'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/users/')({
  component: UsersPage,
});
