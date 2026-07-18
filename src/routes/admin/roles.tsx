import { useEffect, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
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

interface Role {
  id: string;
  name: string;
  title: string;
  description: string | null;
  status: string;
  permissionIds?: string[];
}

interface Permission {
  id?: string;
  code: string;
  title: string;
}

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
  const [allPermissions, setAllPermissions] = useState<Permission[]>([]);
  const [assignedPermIds, setAssignedPermIds] = useState<Set<string>>(
    new Set()
  );
  const [permissionPassword, setPermissionPassword] = useState('');
  const [permissionAssignmentReady, setPermissionAssignmentReady] =
    useState(false);
  const [deletePassword, setDeletePassword] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const listQuery = useQuery({
    queryKey: ['admin-roles', page, debouncedSearch],
    queryFn: () =>
      apiGet<PageResult<Role>>(
        pageQuery('/api/admin/roles', {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
        })
      ),
    placeholderData: keepPreviousData,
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
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const editMutation = useMutation({
    mutationFn: (value: RoleForm & { id: string }) =>
      apiPatch(`/api/admin/roles/${encodeURIComponent(value.id)}`, value),
    onSuccess: () => {
      toast.success(m['admin.roles.updated']());
      setEditingRole(null);
      editForm.reset();
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    },
    onError: (e: Error) => toast.error(e.message),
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
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
    },
    onError: (e: Error) => toast.error(e.message),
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
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function openEdit(r: Role) {
    editForm.reset({
      name: r.name,
      title: r.title,
      description: r.description || '',
    });
    setEditingRole(r);
  }

  // Permissions
  async function openPermissions(r: Role) {
    setPermRole(r);
    setPermissionPassword('');
    setPermissionAssignmentReady(false);
    const perms = await apiGet<PageResult<Permission>>(
      '/api/admin/permissions?page=1&pageSize=100'
    );
    setAllPermissions(perms.items);
    const permissionIds = perms.items
      .map((permission) => permission.id)
      .filter((id): id is string => typeof id === 'string');
    const ready =
      Array.isArray(r.permissionIds) &&
      permissionIds.length === perms.items.length;
    setPermissionAssignmentReady(ready);
    setAssignedPermIds(new Set(ready ? r.permissionIds : []));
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

  const columns: Column<Role>[] = [
    {
      header: m['admin.roles.name_col'](),
      cell: (r) => <span className="font-mono text-sm">{r.name}</span>,
    },
    {
      header: m['admin.roles.title_col'](),
      cell: (r) => <span className="font-medium">{r.title}</span>,
    },
    {
      header: m['admin.roles.description_col'](),
      cell: (r) => (
        <span className="text-muted-foreground">{r.description || '—'}</span>
      ),
    },
    {
      header: m['admin.roles.actions_col'](),
      className: 'w-[120px]',
      cell: (r) => (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => openPermissions(r)}
          >
            <KeyRound className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => openEdit(r)}
          >
            <Pencil className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setDeletingRole(r)}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{m['admin.roles.title']()}</h1>
          <p className="text-muted-foreground">
            {m['admin.roles.description']()}
          </p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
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
                      placeholder={m['admin.roles.description_placeholder']()}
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
            rowKey={(r) => r.id}
            emptyText={m['admin.roles.no_roles']()}
            search={search}
            onSearchChange={setSearch}
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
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
          <div className="max-h-64 space-y-3 overflow-y-auto py-4">
            {allPermissions.map((perm) => (
              <label
                key={perm.id ?? perm.code}
                className="flex cursor-pointer items-center gap-3"
              >
                <Checkbox
                  checked={perm.id ? assignedPermIds.has(perm.id) : false}
                  onCheckedChange={() => perm.id && togglePermission(perm.id)}
                  disabled={!permissionAssignmentReady}
                />
                <div>
                  <div className="text-sm font-medium">{perm.title}</div>
                  <div className="text-muted-foreground font-mono text-xs">
                    {perm.code}
                  </div>
                </div>
              </label>
            ))}
            {allPermissions.length === 0 && (
              <p className="text-muted-foreground py-4 text-center text-sm">
                {m['admin.permissions.no_permissions']()}
              </p>
            )}
            {!permissionAssignmentReady && allPermissions.length > 0 && (
              <p className="text-muted-foreground border-t pt-3 text-xs leading-5">
                当前 API 尚未返回角色既有权限和权限
                ID，暂不允许安全保存，避免误清空已有权限。
              </p>
            )}
            {permissionAssignmentReady && (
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
