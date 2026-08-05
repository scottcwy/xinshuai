import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  Power,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { Link } from '@/core/i18n/navigation';
import {
  ApiError,
  apiGet,
  apiPatch,
  apiPut,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { sameStringSet } from '@/lib/form-utils';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminConflictState,
  AdminErrorState,
  AdminForbiddenState,
  AdminLoadingState,
  AdminNotFoundState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { TextField } from '@/components/form-field';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import {
  normalizeAdminRole,
  normalizeAdminUser,
  normalizeAdminUserRole,
  type AdminRole,
  type AdminUserRole,
  type AdminUser as DashboardAdminUser,
} from '../-identity-types';
import type { DashboardForm } from '../courses/-course-detail-shared';

type UserRole = AdminUserRole;
type AdminUser = DashboardAdminUser;
type RoleOption = AdminRole;

const passwordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
});

const roleSchema = z.object({
  roleIds: z.array(z.string()),
  currentPassword: z.string().min(1, '请输入当前密码'),
});

type PasswordFormValues = z.infer<typeof passwordSchema>;
type RoleFormValues = z.infer<typeof roleSchema>;

const EMPTY_PASSWORD_FORM: PasswordFormValues = { currentPassword: '' };
const EMPTY_ROLE_FORM: RoleFormValues = {
  roleIds: [],
  currentPassword: '',
};

type PasswordForm = DashboardForm<PasswordFormValues, typeof passwordSchema>;
type RolesForm = DashboardForm<RoleFormValues, typeof roleSchema>;

function StatusFormFields({
  form,
  initialValues,
  disabled,
}: {
  form: PasswordForm;
  initialValues: PasswordFormValues;
  disabled: boolean;
}) {
  useEffect(() => {
    form.reset(initialValues);
  }, [form, initialValues]);

  return (
    <form.Field name="currentPassword">
      {(field) => (
        <TextField
          field={field}
          label="当前密码"
          type="password"
          autoComplete="current-password"
          required
          disabled={disabled}
        />
      )}
    </form.Field>
  );
}

function UserRolesFormFields({
  form,
  initialValues,
  roleOptions,
  disabled,
}: {
  form: RolesForm;
  initialValues: RoleFormValues;
  roleOptions: RoleOption[];
  disabled: boolean;
}) {
  useEffect(() => {
    form.reset(initialValues);
  }, [form, initialValues]);

  return (
    <>
      <form.Field name="roleIds">
        {(field) => {
          const selectedRoleIds = field.state.value ?? [];
          return (
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-md border p-3">
              {roleOptions.map((role) => {
                const checked = selectedRoleIds.includes(role.id);
                return (
                  <label
                    key={role.id}
                    className="flex min-w-0 cursor-pointer items-start gap-3"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(next) => {
                        const roleIds = next
                          ? [...selectedRoleIds, role.id]
                          : selectedRoleIds.filter(
                              (roleId) => roleId !== role.id
                            );
                        field.handleChange([...new Set(roleIds)]);
                      }}
                      disabled={disabled}
                      aria-label={`选择角色 ${role.title}`}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium break-words">
                        {role.title}
                      </span>
                      <span className="text-muted-foreground block font-mono text-xs break-all">
                        {role.name}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          );
        }}
      </form.Field>
      <form.Field name="currentPassword">
        {(field) => (
          <TextField
            field={field}
            label="当前密码"
            type="password"
            autoComplete="current-password"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
    </>
  );
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function statusLabel(isActive: boolean) {
  return isActive ? '启用中' : '已禁用';
}

function MutationFeedback({
  error,
  onRetry,
  onReload,
  retrying,
}: {
  error: unknown;
  onRetry: () => void;
  onReload: () => void;
  retrying: boolean;
}) {
  if (!error) return null;
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        message={error.message}
        onReload={onReload}
        retrying={retrying}
        compact
      />
    );
  }
  return (
    <AdminErrorState
      error={error}
      onRetry={onRetry}
      retrying={retrying}
      title="操作失败"
      compact
    />
  );
}

function UserDetailPage() {
  const { userId } = Route.useParams();
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWriteStatus =
    permissionsQuery.data?.hasPermission('users.write') ?? false;
  const canReadRoles =
    permissionsQuery.data?.hasPermission('roles.read') ?? false;
  const canWriteRoles =
    permissionsQuery.data?.hasPermission('users.roles.write') ?? false;

  const [statusTarget, setStatusTarget] = useState<boolean | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const rolesInitialValuesRef = useRef<RoleFormValues>(EMPTY_ROLE_FORM);

  const userQuery = useQuery({
    queryKey: ['admin-user', userId],
    queryFn: async () =>
      normalizeAdminUser(
        await apiGet<unknown>(`/api/admin/users/${encodeURIComponent(userId)}`)
      ),
    enabled: Boolean(userId),
    retry: false,
  });

  const rolesQuery = useQuery({
    queryKey: ['admin-roles', 'user-detail-options'],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<RoleOption>>(
            pageQuery('/api/admin/roles', { page, pageSize })
          ),
        100
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminRole),
      };
    },
    enabled: Boolean(userQuery.data && canReadRoles),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const statusForm = useForm({
    defaultValues: EMPTY_PASSWORD_FORM,
    validators: { onSubmit: passwordSchema },
    onSubmit: async ({ value }) => {
      if (statusTarget === null) return;
      await statusMutation.mutateAsync({
        userId,
        isActive: statusTarget,
        currentPassword: value.currentPassword,
      });
    },
  });

  const rolesForm = useForm({
    defaultValues: EMPTY_ROLE_FORM,
    validators: { onSubmit: roleSchema },
    onSubmit: async ({ value }) => {
      const initialValues = rolesInitialValuesRef.current;
      if (sameStringSet(value.roleIds, initialValues.roleIds)) {
        setRolesOpen(false);
        return;
      }
      await rolesMutation.mutateAsync({
        userId,
        roleIds: value.roleIds,
        expectedRoleIds: initialValues.roleIds,
        currentPassword: value.currentPassword,
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (input: {
      userId: string;
      isActive: boolean;
      currentPassword: string;
    }) =>
      apiPatch<unknown>(
        `/api/admin/users/${encodeURIComponent(input.userId)}/status`,
        {
          isActive: input.isActive,
          currentPassword: input.currentPassword,
        }
      ),
    onSuccess: (data) => {
      const user = normalizeAdminUser(data);
      toast.success(user.isActive ? '用户已重新启用' : '用户已禁用');
      statusForm.reset();
      setStatusTarget(null);
      queryClient.setQueryData(['admin-user', userId], user);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  const rolesMutation = useMutation({
    mutationFn: (input: {
      userId: string;
      roleIds: string[];
      expectedRoleIds: string[];
      currentPassword: string;
    }) =>
      apiPut<unknown[]>(
        `/api/admin/users/${encodeURIComponent(input.userId)}/roles`,
        {
          roleIds: input.roleIds,
          expectedRoleIds: input.expectedRoleIds,
          currentPassword: input.currentPassword,
        }
      ).then((roles) => roles.map(normalizeAdminUserRole)),
    onSuccess: () => {
      toast.success('用户角色已更新');
      rolesForm.reset();
      setRolesOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['admin-user', userId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  const roleOptions = rolesQuery.data?.items ?? [];
  const assignedRoleIds =
    userQuery.data?.roles.map((role) => role.roleId) ?? [];
  const roleOptionsReady = Boolean(
    canReadRoles &&
    rolesQuery.isSuccess &&
    rolesQuery.data.total === roleOptions.length &&
    assignedRoleIds.every((roleId) =>
      roleOptions.some((role) => role.id === roleId)
    )
  );

  function openStatusDialog() {
    if (!userQuery.data || !canWriteStatus) return;
    statusMutation.reset();
    setStatusTarget(!userQuery.data.isActive);
  }

  function closeStatusDialog() {
    if (statusMutation.isPending) return;
    statusMutation.reset();
    statusForm.reset();
    setStatusTarget(null);
  }

  function openRolesDialog() {
    if (!userQuery.data || !canWriteRoles || !canReadRoles) return;
    rolesMutation.reset();
    rolesInitialValuesRef.current = {
      roleIds: userQuery.data.roles.map((role) => role.roleId),
      currentPassword: '',
    };
    setRolesOpen(true);
  }

  function closeRolesDialog() {
    if (rolesMutation.isPending) return;
    rolesMutation.reset();
    rolesForm.reset();
    setRolesOpen(false);
  }

  function reloadAfterConflict(mutation: { reset: () => void }) {
    mutation.reset();
    void userQuery.refetch();
    void rolesQuery.refetch();
  }

  function retryStatusMutation() {
    if (statusMutation.variables)
      statusMutation.mutate(statusMutation.variables);
  }

  function retryRolesMutation() {
    if (rolesMutation.variables) rolesMutation.mutate(rolesMutation.variables);
  }

  if (userQuery.isPending) {
    return (
      <div className="space-y-6 p-6 lg:p-8">
        <AdminLoadingState label="正在加载用户详情" />
      </div>
    );
  }

  if (userQuery.isError) {
    if (userQuery.error instanceof ApiError && userQuery.error.status === 404) {
      return (
        <div className="space-y-6 p-6 lg:p-8">
          <AdminPageHeader
            eyebrow="管理后台"
            title="用户详情"
            action={
              <Button variant="outline" render={<Link href="/admin/users" />}>
                <ArrowLeft data-icon="inline-start" />
                返回用户列表
              </Button>
            }
          />
          <AdminNotFoundState
            description={userQuery.error.message}
            onRetry={() => userQuery.refetch()}
            retrying={userQuery.isFetching}
          />
        </div>
      );
    }
    return (
      <div className="space-y-6 p-6 lg:p-8">
        <AdminPageHeader
          eyebrow="管理后台"
          title="用户详情"
          action={
            <Button variant="outline" render={<Link href="/admin/users" />}>
              <ArrowLeft data-icon="inline-start" />
              返回用户列表
            </Button>
          }
        />
        <AdminErrorState
          error={userQuery.error}
          onRetry={() => userQuery.refetch()}
          retrying={userQuery.isFetching}
        />
      </div>
    );
  }

  const user = userQuery.data;
  if (!user) return null;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 用户"
        title={user.name || user.email}
        description="查看身份、有效管理角色和账户状态。状态与角色变更会撤销受影响会话并记录审计。"
        action={
          <Button variant="outline" render={<Link href="/admin/users" />}>
            <ArrowLeft data-icon="inline-start" />
            返回用户列表
          </Button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserRound className="size-4" />
              身份信息
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center">
              <Avatar className="size-16 shrink-0">
                <AvatarImage src={user.image || undefined} alt={user.name} />
                <AvatarFallback>
                  {(user.name || user.email).charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 space-y-1">
                <p className="truncate text-lg font-semibold">
                  {user.name || '未设置姓名'}
                </p>
                <p className="text-muted-foreground text-sm break-all">
                  {user.email}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Badge variant={user.isActive ? 'default' : 'destructive'}>
                    {statusLabel(user.isActive)}
                  </Badge>
                  <Badge variant={user.emailVerified ? 'secondary' : 'outline'}>
                    {user.emailVerified ? '邮箱已验证' : '邮箱未验证'}
                  </Badge>
                </div>
              </div>
            </div>

            <dl className="grid min-w-0 gap-4 border-t pt-5 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted-foreground">用户 ID</dt>
                <dd className="mt-1 font-mono text-xs break-all">{user.id}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground">注册时间</dt>
                <dd className="mt-1 break-words">
                  {formatDate(user.createdAt)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground">最后更新时间</dt>
                <dd className="mt-1 break-words">
                  {formatDate(user.updatedAt)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="size-4" />
              账户操作
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {statusMutation.error && statusTarget === null && (
              <MutationFeedback
                error={statusMutation.error}
                onRetry={retryStatusMutation}
                onReload={() => reloadAfterConflict(statusMutation)}
                retrying={statusMutation.isPending}
              />
            )}
            {rolesMutation.error && !rolesOpen && (
              <MutationFeedback
                error={rolesMutation.error}
                onRetry={retryRolesMutation}
                onReload={() => reloadAfterConflict(rolesMutation)}
                retrying={rolesMutation.isPending}
              />
            )}
            <Button
              className="w-full justify-start"
              variant={user.isActive ? 'destructive' : 'outline'}
              onClick={openStatusDialog}
              disabled={!canWriteStatus || statusMutation.isPending}
              title={
                canWriteStatus
                  ? user.isActive
                    ? '禁用用户'
                    : '重新启用用户'
                  : '暂不能修改账户状态'
              }
            >
              <Power className="size-4" />
              {user.isActive ? '禁用用户' : '重新启用用户'}
            </Button>
            <Button
              className="w-full justify-start"
              variant="outline"
              onClick={openRolesDialog}
              disabled={
                !canReadRoles || !canWriteRoles || rolesMutation.isPending
              }
              title={
                canReadRoles && canWriteRoles
                  ? '管理用户角色'
                  : '暂不能编辑用户角色'
              }
            >
              <KeyRound className="size-4" />
              管理用户角色
            </Button>
            {!canWriteStatus && (
              <p className="text-muted-foreground text-xs leading-5">
                当前账号没有账户状态管理权限，状态修改入口已禁用。
              </p>
            )}
            {(!canReadRoles || !canWriteRoles) && (
              <p className="text-muted-foreground text-xs leading-5">
                当前账号没有完整的角色查看或编辑权限，角色写入入口已禁用。
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">有效管理角色</CardTitle>
        </CardHeader>
        <CardContent>
          {user.roles.length === 0 ? (
            <div className="flex min-h-32 flex-col items-center justify-center gap-2 text-center">
              <p className="font-medium" role="status">
                暂无有效管理角色
              </p>
              <p className="text-muted-foreground text-sm">
                该用户当前没有有效的管理员或教师角色。
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {user.roles.map((role) => (
                <div
                  key={role.roleId}
                  className="min-w-0 rounded-md border p-4"
                >
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{role.roleTitle}</p>
                      <p className="text-muted-foreground mt-1 font-mono text-xs break-all">
                        {role.roleName}
                      </p>
                    </div>
                    <CheckCircle2 className="text-primary size-4 shrink-0" />
                  </div>
                  <p className="text-muted-foreground mt-3 text-xs">
                    有效期：
                    {role.expiresAt ? formatDate(role.expiresAt) : '长期有效'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={statusTarget !== null}
        onOpenChange={(open) => {
          if (!open) closeStatusDialog();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {statusTarget ? '重新启用用户' : '禁用用户'}
            </DialogTitle>
            <DialogDescription>
              此操作针对当前用户立即生效，并会撤销该用户的活动会话；重新启用后不会自动创建新会话。
            </DialogDescription>
          </DialogHeader>
          <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-md border p-3 text-sm">
            <LockKeyhole className="text-destructive mt-0.5 size-4 shrink-0" />
            <dl className="grid min-w-0 gap-2 sm:grid-cols-[72px_1fr]">
              <dt className="text-muted-foreground">目标用户</dt>
              <dd className="min-w-0 font-medium break-words">
                {user.name || user.email}
              </dd>
              <dt className="text-muted-foreground">操作后果</dt>
              <dd className="min-w-0 break-words">
                {statusTarget
                  ? '用户重新登录后才能建立新会话。'
                  : '用户将立即失去当前会话，但订单、资格、进度和提交不会删除。'}
              </dd>
            </dl>
          </div>
          {statusMutation.error && (
            <MutationFeedback
              error={statusMutation.error}
              onRetry={retryStatusMutation}
              onReload={() => reloadAfterConflict(statusMutation)}
              retrying={statusMutation.isPending}
            />
          )}
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void statusForm.handleSubmit();
            }}
          >
            <StatusFormFields
              form={statusForm}
              initialValues={EMPTY_PASSWORD_FORM}
              disabled={statusMutation.isPending}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeStatusDialog}
                disabled={statusMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant={statusTarget ? 'default' : 'destructive'}
                disabled={statusMutation.isPending}
              >
                {statusMutation.isPending ? '提交中' : '确认操作'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={rolesOpen}
        onOpenChange={(open) => {
          if (!open) closeRolesDialog();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>管理用户角色</DialogTitle>
            <DialogDescription>
              修改角色后，受影响的登录会话将失效，用户需要重新登录。
            </DialogDescription>
          </DialogHeader>
          {rolesMutation.error && (
            <MutationFeedback
              error={rolesMutation.error}
              onRetry={retryRolesMutation}
              onReload={() => reloadAfterConflict(rolesMutation)}
              retrying={rolesMutation.isPending}
            />
          )}
          {!canReadRoles || !canWriteRoles ? (
            <AdminForbiddenState
              compact
              title="无权管理用户角色"
              description="当前账号没有读取角色或替换用户角色所需的权限。"
            />
          ) : rolesQuery.isPending ? (
            <div className="space-y-3 py-4" role="status" aria-busy="true">
              <div className="bg-muted h-4 w-32 animate-pulse rounded" />
              <div className="bg-muted h-4 w-48 animate-pulse rounded" />
              <div className="bg-muted h-4 w-40 animate-pulse rounded" />
            </div>
          ) : rolesQuery.isError ? (
            <AdminErrorState
              error={rolesQuery.error}
              onRetry={() => rolesQuery.refetch()}
              retrying={rolesQuery.isFetching}
              compact
            />
          ) : !roleOptionsReady ? (
            <AdminForbiddenState
              compact
              title="角色选项不完整"
              description="角色选项加载不完整，暂时无法安全修改。请重新加载后再试。"
            />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void rolesForm.handleSubmit();
              }}
            >
              <UserRolesFormFields
                form={rolesForm}
                initialValues={rolesInitialValuesRef.current}
                roleOptions={roleOptions}
                disabled={rolesMutation.isPending}
              />
              <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-md border p-3 text-xs leading-5">
                <ShieldAlert className="text-destructive mt-0.5 size-4 shrink-0" />
                <span>
                  目标用户：{user.name || user.email}
                  。保存会完整替换角色集合，并可能撤销其活动会话；每次保存都要求当前密码。
                </span>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeRolesDialog}
                  disabled={rolesMutation.isPending}
                >
                  取消
                </Button>
                <Button type="submit" disabled={rolesMutation.isPending}>
                  {rolesMutation.isPending ? '保存中' : '保存角色'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/users/$userId')({
  component: UserDetailPage,
});
