import { useEffect, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  apiDelete,
  ApiError,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { adminTableLabels } from '@/components/admin/admin-labels';
import {
  AdminConflictState,
  AdminContractState,
  AdminErrorState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { TextField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

import {
  normalizeAdminPermission,
  normalizeAdminRole,
  normalizeAdminRolePermissions,
  type AdminPermission,
  type AdminRole,
  type AdminRolePermissions,
} from './-identity-types';

type Role = AdminRole;
type Permission = AdminPermission;
type RolePermissionsResponse = AdminRolePermissions;

const PAGE_SIZE = 10;

const roleSchema = z.object({
  name: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
});
type RoleForm = z.infer<typeof roleSchema>;
const emptyForm: RoleForm = { name: '', title: '', description: '' };

function RolesPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Dialogs
  const [createOpen, setCreateOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [deletingRole, setDeletingRole] = useState<Role | null>(null);

  // Permissions dialog
  const [permRole, setPermRole] = useState<Role | null>(null);
  const [assignedPermIds, setAssignedPermIds] = useState<Set<string>>(
    new Set()
  );
  const [permissionPassword, setPermissionPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);

  const currentUserPermissions = useUserPermissions();
  const canWriteRoles =
    currentUserPermissions.data?.hasPermission('roles.write') ?? false;
  const canDeleteRoles =
    currentUserPermissions.data?.hasPermission('roles.delete') ?? false;
  const canWriteRolePermissions =
    currentUserPermissions.data?.hasPermission('roles.permissions.write') ??
    false;
  const canEditRolePermissions =
    canWriteRolePermissions && permRole?.isSystem !== true;

  const permissionRegistryQuery = useQuery({
    queryKey: ['admin-permissions', 'registry', 1, 100],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<Permission>>(
            pageQuery('/api/admin/permissions', { page, pageSize })
          ),
        100
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminPermission),
      };
    },
    enabled: !!permRole,
    retry: false,
  });
  const permissionItems = permissionRegistryQuery.data?.items ?? [];
  const permissionIds = permissionItems
    .map((permission) => permission.id)
    .filter((id): id is string => typeof id === 'string');

  // Fetch the role's currently assigned permission IDs from the frozen endpoint
  const rolePermissionsQuery = useQuery({
    queryKey: ['admin-role-permissions', permRole?.id],
    queryFn: async () =>
      normalizeAdminRolePermissions(
        await apiGet<RolePermissionsResponse>(
          `/api/admin/roles/${encodeURIComponent(permRole!.id)}/permissions`
        )
      ),
    enabled: !!permRole,
    retry: false,
  });
  const assignedPermissionIds = rolePermissionsQuery.data?.permissionIds ?? [];
  const permissionAssignmentReady = Boolean(
    permRole &&
    permissionRegistryQuery.isSuccess &&
    rolePermissionsQuery.isSuccess &&
    permissionIds.length === permissionItems.length &&
    assignedPermissionIds.every((id) => permissionIds.includes(id))
  );

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // When the role's permissions fetch resolves, populate the checkbox state
  useEffect(() => {
    if (rolePermissionsQuery.data) {
      setAssignedPermIds(new Set(rolePermissionsQuery.data.permissionIds));
    }
  }, [rolePermissionsQuery.data]);

  function handleWriteError(error: Error) {
    if (error instanceof ApiError && error.isConflict) {
      setWriteConflict(error);
      setWriteError(null);
      return;
    }
    setWriteError(error);
  }

  function reloadAfterWriteConflict() {
    setWriteConflict(null);
    void queryClient.refetchQueries({ queryKey: ['admin-roles'] });
  }

  function clearWriteFeedback() {
    setWriteConflict(null);
    setWriteError(null);
  }

  const listQuery = useQuery({
    queryKey: ['admin-roles', page, debouncedSearch],
    queryFn: async () => {
      const result = await apiGet<PageResult<Role>>(
        pageQuery('/api/admin/roles', {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
        })
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminRole),
      };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const createForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: roleSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync(value);
    },
  });

  const editForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: roleSchema },
    onSubmit: async ({ value }) => {
      if (!editingRole) return;
      await editMutation.mutateAsync({ id: editingRole.id, ...value });
    },
  });

  const createMutation = useMutation({
    mutationFn: (value: RoleForm) => apiPost('/api/admin/roles', value),
    onSuccess: () => {
      toast.success(m['admin.roles.created']());
      setCreateOpen(false);
      createForm.reset();
      setWriteConflict(null);
      setWriteError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    },
    onError: handleWriteError,
  });

  const editMutation = useMutation({
    mutationFn: (value: RoleForm & { id: string }) =>
      apiPatch(`/api/admin/roles/${encodeURIComponent(value.id)}`, {
        name: value.name,
        title: value.title,
        description: value.description,
      }),
    onSuccess: () => {
      toast.success(m['admin.roles.updated']());
      setEditingRole(null);
      editForm.reset();
      setWriteConflict(null);
      setWriteError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    },
    onError: handleWriteError,
  });

  const deleteMutation = useMutation({
    mutationFn: (vars: { id: string; currentPassword: string }) =>
      apiDelete(`/api/admin/roles/${encodeURIComponent(vars.id)}`, {
        currentPassword: vars.currentPassword,
      }),
    onSuccess: () => {
      toast.success(m['admin.roles.deleted']());
      setDeletingRole(null);
      setDeletePassword('');
      setWriteConflict(null);
      setWriteError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    },
    onError: handleWriteError,
  });

  const savePermissionsMutation = useMutation({
    mutationFn: (vars: {
      roleId: string;
      permissionIds: string[];
      currentPassword: string;
    }) =>
      apiPut(
        `/api/admin/roles/${encodeURIComponent(vars.roleId)}/permissions`,
        {
          permissionIds: vars.permissionIds,
          currentPassword: vars.currentPassword,
        }
      ),
    onSuccess: () => {
      toast.success(m['admin.roles.permissions_saved']());
      setPermRole(null);
      setPermissionPassword('');
      setWriteConflict(null);
      setWriteError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
      queryClient.invalidateQueries({
        queryKey: ['admin-role-permissions'],
      });
    },
    onError: handleWriteError,
  });

  function openEdit(r: Role) {
    clearWriteFeedback();
    editForm.reset({
      name: r.name,
      title: r.title,
      description: r.description || '',
    });
    setEditingRole(r);
  }

  function openDelete(r: Role) {
    clearWriteFeedback();
    setDeletePassword('');
    setDeletingRole(r);
  }

  // Permissions
  function openPermissions(r: Role) {
    clearWriteFeedback();
    setPermRole(r);
    setPermissionPassword('');
    // Seeds will be set when rolePermissionsQuery resolves
    setAssignedPermIds(new Set());
  }

  function togglePermission(permId: string) {
    setAssignedPermIds((prev) => {
      const next = new Set(prev);
      if (next.has(permId)) next.delete(permId);
      else next.add(permId);
      return next;
    });
  }

  function handleSavePermissions() {
    if (!canEditRolePermissions) return;
    if (!permRole || !permissionAssignmentReady) return;
    if (!permissionPassword) {
      toast.error('请输入当前密码');
      return;
    }
    savePermissionsMutation.mutate({
      roleId: permRole.id,
      permissionIds: [...assignedPermIds],
      currentPassword: permissionPassword,
    });
  }

  function retryWrite() {
    if (createMutation.error === writeError && createMutation.variables) {
      createMutation.mutate(createMutation.variables);
      return;
    }
    if (editMutation.error === writeError && editMutation.variables) {
      editMutation.mutate(editMutation.variables);
      return;
    }
    if (deleteMutation.error === writeError && deleteMutation.variables) {
      deleteMutation.mutate(deleteMutation.variables);
      return;
    }
    if (
      savePermissionsMutation.error === writeError &&
      savePermissionsMutation.variables
    ) {
      savePermissionsMutation.mutate(savePermissionsMutation.variables);
    }
  }

  const columns: Column<Role>[] = [
    {
      id: 'name',
      header: m['admin.roles.name_col'](),
      cell: (r) => <span className="font-mono text-sm">{r.name}</span>,
    },
    {
      id: 'title',
      header: m['admin.roles.title_col'](),
      cell: (r) => <span className="font-medium">{r.title}</span>,
    },
    {
      id: 'status',
      header: m['admin.roles.status_col'](),
      cell: (r) => (r.isSystem ? '系统角色' : r.status),
    },
    {
      id: 'description',
      header: m['admin.roles.description_col'](),
      cell: (r) => (
        <span className="text-muted-foreground">{r.description || '—'}</span>
      ),
    },
    {
      id: 'actions',
      header: m['admin.roles.actions_col'](),
      enableHiding: false,
      className: 'w-[120px]',
      cell: (r) => (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-11 sm:size-7"
            onClick={() => openPermissions(r)}
            aria-label={`管理 ${r.title} 的权限`}
            title={`管理 ${r.title} 的权限`}
          >
            <KeyRound className="size-3" />
          </Button>
          {canWriteRoles && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openEdit(r)}
              aria-label={`编辑 ${r.title}`}
              title={`编辑 ${r.title}`}
            >
              <Pencil className="size-3" />
            </Button>
          )}
          {canDeleteRoles && !r.isSystem && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openDelete(r)}
              aria-label={`删除 ${r.title}`}
              title={`删除 ${r.title}`}
            >
              <Trash2 className="size-3" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const hasOpenWriteDialog =
    createOpen || Boolean(editingRole || deletingRole || permRole);

  return (
    <div className="space-y-6 p-6">
      <AdminPageHeader
        eyebrow="管理后台"
        title={m['admin.roles.title']()}
        description={m['admin.roles.description']()}
        action={
          canWriteRoles && (
            <Dialog
              open={createOpen}
              onOpenChange={(open) => {
                if (open) clearWriteFeedback();
                setCreateOpen(open);
              }}
            >
              <DialogTrigger className="bg-primary text-primary-foreground hover:bg-primary/80 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors">
                <Plus className="size-4" />
                {m['admin.roles.create_role']()}
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{m['admin.roles.create_title']()}</DialogTitle>
                  <DialogDescription>
                    {m['admin.roles.create_description']()}
                  </DialogDescription>
                </DialogHeader>
                {createMutation.error === writeConflict && writeConflict && (
                  <AdminConflictState
                    message={writeConflict.message}
                    onReload={reloadAfterWriteConflict}
                    retrying={listQuery.isFetching}
                    compact
                  />
                )}
                {createMutation.error === writeError && writeError && (
                  <AdminErrorState
                    error={writeError}
                    onRetry={retryWrite}
                    retrying={createMutation.isPending}
                    title="操作失败"
                    compact
                  />
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    createForm.handleSubmit();
                  }}
                >
                  <div className="space-y-4 py-4">
                    <createForm.Field name="name">
                      {(field) => (
                        <TextField
                          field={field}
                          label={m['admin.roles.name_field']()}
                          placeholder={m['admin.roles.name_placeholder']()}
                        />
                      )}
                    </createForm.Field>
                    <createForm.Field name="title">
                      {(field) => (
                        <TextField
                          field={field}
                          label={m['admin.roles.title_field']()}
                          placeholder={m['admin.roles.title_placeholder']()}
                        />
                      )}
                    </createForm.Field>
                    <createForm.Field name="description">
                      {(field) => (
                        <TextField
                          field={field}
                          label={m['admin.roles.description_field']()}
                          placeholder={m[
                            'admin.roles.description_placeholder'
                          ]()}
                        />
                      )}
                    </createForm.Field>
                  </div>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                    >
                      {m['admin.roles.cancel']()}
                    </Button>
                    <Button type="submit" disabled={createMutation.isPending}>
                      {m['admin.roles.save']()}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          )
        }
      />

      {!canWriteRoles &&
        !canDeleteRoles &&
        !canWriteRolePermissions &&
        currentUserPermissions.isSuccess && (
          <AdminReadOnlyNotice resource="角色和角色权限" />
        )}

      {writeConflict && !hasOpenWriteDialog && (
        <AdminConflictState
          message={writeConflict.message}
          onReload={reloadAfterWriteConflict}
          retrying={listQuery.isFetching}
        />
      )}

      {writeError && !hasOpenWriteDialog && (
        <AdminErrorState
          error={writeError}
          onRetry={retryWrite}
          retrying={
            createMutation.isPending ||
            editMutation.isPending ||
            deleteMutation.isPending ||
            savePermissionsMutation.isPending
          }
          title="操作失败"
        />
      )}

      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            total={listQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(r) => r.id}
            columnPreferenceKey="roles"
            tableLabel="角色列表"
            emptyText={m['admin.roles.no_roles']()}
            search={search}
            onSearchChange={setSearch}
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
            labels={adminTableLabels}
          />
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog
        open={!!editingRole}
        onOpenChange={(v) => !v && setEditingRole(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m['admin.roles.edit_title']()}</DialogTitle>
            <DialogDescription>
              {m['admin.roles.edit_description']()}
            </DialogDescription>
          </DialogHeader>
          {editMutation.error === writeConflict && writeConflict && (
            <AdminConflictState
              message={writeConflict.message}
              onReload={reloadAfterWriteConflict}
              retrying={listQuery.isFetching}
              compact
            />
          )}
          {editMutation.error === writeError && writeError && (
            <AdminErrorState
              error={writeError}
              onRetry={retryWrite}
              retrying={editMutation.isPending}
              title="操作失败"
              compact
            />
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              editForm.handleSubmit();
            }}
          >
            <div className="space-y-4 py-4">
              <editForm.Field name="name">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['admin.roles.name_field']()}
                    placeholder={m['admin.roles.name_placeholder']()}
                    disabled={editingRole?.isSystem === true}
                  />
                )}
              </editForm.Field>
              <editForm.Field name="title">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['admin.roles.title_field']()}
                    placeholder={m['admin.roles.title_placeholder']()}
                  />
                )}
              </editForm.Field>
              <editForm.Field name="description">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['admin.roles.description_field']()}
                    placeholder={m['admin.roles.description_placeholder']()}
                  />
                )}
              </editForm.Field>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingRole(null)}
              >
                {m['admin.roles.cancel']()}
              </Button>
              <Button type="submit" disabled={editMutation.isPending}>
                {m['admin.roles.save']()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <Dialog
        open={!!deletingRole}
        onOpenChange={(v) => {
          if (!v) {
            setDeletingRole(null);
            setDeletePassword('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m['admin.roles.delete_title']()}</DialogTitle>
            <DialogDescription>
              {m['admin.roles.delete_confirm']()}
            </DialogDescription>
          </DialogHeader>
          {deleteMutation.error === writeConflict && writeConflict && (
            <AdminConflictState
              message={writeConflict.message}
              onReload={reloadAfterWriteConflict}
              retrying={listQuery.isFetching}
              compact
            />
          )}
          {deleteMutation.error === writeError && writeError && (
            <AdminErrorState
              error={writeError}
              onRetry={retryWrite}
              retrying={deleteMutation.isPending}
              title="操作失败"
              compact
            />
          )}
          {deletingRole && (
            <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm">
              <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
              <dl className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[72px_1fr]">
                <dt className="text-muted-foreground">目标角色</dt>
                <dd className="min-w-0 font-medium break-words">
                  {deletingRole.title}
                </dd>
                <dt className="text-muted-foreground">内部名称</dt>
                <dd className="min-w-0 font-mono text-xs break-all">
                  {deletingRole.name}
                </dd>
                <dt className="text-muted-foreground">操作后果</dt>
                <dd className="min-w-0 break-words">
                  {m['admin.roles.delete_confirm']()}
                </dd>
              </dl>
            </div>
          )}
          <div className="space-y-1.5 py-2">
            <label
              className="text-sm font-medium"
              htmlFor="delete-role-password"
            >
              当前密码
            </label>
            <Input
              id="delete-role-password"
              type="password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
              autoComplete="current-password"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeletingRole(null);
                setDeletePassword('');
              }}
            >
              {m['admin.roles.cancel']()}
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending || !deletePassword}
              onClick={() => {
                if (!deletingRole || !deletePassword) return;
                deleteMutation.mutate({
                  id: deletingRole.id,
                  currentPassword: deletePassword,
                });
              }}
            >
              {m['admin.roles.confirm_delete']()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Permissions Dialog */}
      <Dialog
        open={!!permRole}
        onOpenChange={(v) => {
          if (!v) {
            setPermRole(null);
            setPermissionPassword('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {m['admin.roles.manage_permissions_title']()}
            </DialogTitle>
            <DialogDescription>
              {m['admin.roles.manage_permissions_description']()}
            </DialogDescription>
          </DialogHeader>
          {savePermissionsMutation.error === writeConflict && writeConflict && (
            <AdminConflictState
              message={writeConflict.message}
              onReload={reloadAfterWriteConflict}
              retrying={listQuery.isFetching}
              compact
            />
          )}
          {savePermissionsMutation.error === writeError && writeError && (
            <AdminErrorState
              error={writeError}
              onRetry={retryWrite}
              retrying={savePermissionsMutation.isPending}
              title="操作失败"
              compact
            />
          )}
          <div className="max-h-64 space-y-3 overflow-y-auto py-4">
            {(permissionRegistryQuery.isPending ||
              rolePermissionsQuery.isPending) &&
              Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="flex items-center gap-3">
                  <Skeleton className="size-4" />
                  <Skeleton className="h-4 w-48" />
                </div>
              ))}
            {(permissionRegistryQuery.isError ||
              rolePermissionsQuery.isError) && (
              <AdminErrorState
                error={
                  permissionRegistryQuery.error || rolePermissionsQuery.error
                }
                onRetry={() => {
                  permissionRegistryQuery.refetch();
                  rolePermissionsQuery.refetch();
                }}
                retrying={
                  permissionRegistryQuery.isFetching ||
                  rolePermissionsQuery.isFetching
                }
                compact
              />
            )}
            {permissionAssignmentReady &&
              permissionRegistryQuery.isSuccess &&
              rolePermissionsQuery.isSuccess &&
              permissionItems.map((perm) => (
                <label
                  key={perm.id ?? perm.code}
                  className="flex cursor-pointer items-center gap-3"
                >
                  <Checkbox
                    checked={perm.id ? assignedPermIds.has(perm.id) : false}
                    onCheckedChange={() => perm.id && togglePermission(perm.id)}
                    disabled={
                      !permissionAssignmentReady || !canEditRolePermissions
                    }
                  />
                  <div>
                    <div className="text-sm font-medium">{perm.title}</div>
                    <div className="text-muted-foreground font-mono text-xs">
                      {perm.code}
                    </div>
                  </div>
                </label>
              ))}
            {permissionRegistryQuery.isSuccess &&
              rolePermissionsQuery.isSuccess &&
              !permissionAssignmentReady && (
                <AdminContractState
                  endpoint="GET /api/admin/roles/:roleId/permissions; GET /api/admin/permissions"
                  fields="权限注册表 id: string 与角色已分配的 permissionId: string"
                  errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN"
                  connected
                />
              )}
            {permissionRegistryQuery.isSuccess &&
              rolePermissionsQuery.isSuccess &&
              permissionItems.length === 0 && (
                <p className="text-muted-foreground py-4 text-center text-sm">
                  {m['admin.permissions.no_permissions']()}
                </p>
              )}
            {permissionAssignmentReady && !canEditRolePermissions && (
              <p className="text-muted-foreground border-t pt-3 text-xs leading-5">
                {permRole?.isSystem
                  ? 'admin/teacher 内置角色的权限由系统维护，只能查看已注册权限码。'
                  : '当前账号没有修改角色权限的权限，只能查看已注册权限码。'}
              </p>
            )}
            {permissionAssignmentReady && canEditRolePermissions && (
              <div className="space-y-1.5 border-t pt-3">
                <label
                  className="text-sm font-medium"
                  htmlFor="permission-password"
                >
                  当前密码
                </label>
                <Input
                  id="permission-password"
                  type="password"
                  value={permissionPassword}
                  onChange={(event) =>
                    setPermissionPassword(event.target.value)
                  }
                  autoComplete="current-password"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPermRole(null)}>
              {m['admin.roles.cancel']()}
            </Button>
            <Button
              onClick={handleSavePermissions}
              disabled={
                !permissionAssignmentReady ||
                !canEditRolePermissions ||
                !permissionPassword ||
                savePermissionsMutation.isPending
              }
            >
              {m['admin.roles.save']()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/roles')({
  component: RolesPage,
});
