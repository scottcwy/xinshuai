import { useEffect, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { MoreHorizontal, Shield } from 'lucide-react';
import { toast } from 'sonner';

import { apiGet, apiPut, pageQuery, type PageResult } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { DataTable, type Column } from '@/components/data-table';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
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
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface UserRole {
  id: string;
  name: string;
  title: string;
}

interface User {
  id: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
  status?: string;
  roles?: UserRole[];
  tags?: string[];
}

interface RoleInfo {
  id: string;
  name: string;
  title: string;
}

const PAGE_SIZE = 10;

function UsersPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [managingUser, setManagingUser] = useState<User | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const listQuery = useQuery({
    queryKey: ['admin-users', page, debouncedSearch],
    queryFn: () =>
      apiGet<PageResult<User>>(
        pageQuery('/api/admin/users', {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
        })
      ),
    placeholderData: keepPreviousData,
  });

  const allRolesQuery = useQuery({
    queryKey: ['admin-roles-all'],
    queryFn: () =>
      apiGet<PageResult<RoleInfo>>('/api/admin/roles?page=1&pageSize=100'),
    enabled: !!managingUser,
  });

  const userDetailQuery = useQuery({
    queryKey: ['admin-user', managingUser?.id],
    queryFn: () =>
      apiGet<User>(`/api/admin/users/${encodeURIComponent(managingUser!.id)}`),
    enabled: !!managingUser,
  });

  const assignedRoles =
    userDetailQuery.data?.roles ?? managingUser?.roles ?? [];
  const assignedRoleIds = new Set(assignedRoles.map((role) => role.id));
  const allRoles = allRolesQuery.data?.items ?? [];

  const updateRolesMutation = useMutation({
    mutationFn: (vars: { userId: string; roleIds: string[] }) =>
      apiPut(`/api/admin/users/${encodeURIComponent(vars.userId)}/roles`, {
        roleIds: vars.roleIds,
      }),
    onSuccess: () => {
      toast.success('用户角色已更新');
      queryClient.invalidateQueries({
        queryKey: ['admin-user', managingUser?.id],
      });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function toggleRole(roleId: string) {
    if (!managingUser || updateRolesMutation.isPending) return;
    const next = new Set(assignedRoleIds);
    if (next.has(roleId)) next.delete(roleId);
    else next.add(roleId);
    updateRolesMutation.mutate({
      userId: managingUser.id,
      roleIds: [...next],
    });
  }

  const columns: Column<User>[] = [
    {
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
      header: m['admin.users.email_col'](),
      cell: (user) => user.email,
    },
    {
      header: '状态',
      cell: (user) => user.status || '—',
    },
    {
      header: '角色',
      cell: (user) =>
        user.roles?.length
          ? user.roles.map((role) => role.title).join('、')
          : '—',
    },
    {
      header: '标签',
      cell: (user) => (user.tags?.length ? user.tags.join('、') : '—'),
    },
    {
      header: m['admin.users.joined_col'](),
      cell: (user) => (
        <span className="text-muted-foreground">
          {new Date(user.createdAt).toLocaleDateString('zh-CN')}
        </span>
      ),
    },
    {
      header: m['admin.users.actions_col'](),
      className: 'w-[80px]',
      cell: (user) => (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={`管理 ${user.name || user.email} 的角色`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setManagingUser(user)}>
              <Shield className="size-4" />
              {m['admin.users.manage_roles_title']()}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {m['admin.users.title']()}
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          用户状态、管理角色和学员标签；不在 Dashboard 操作通用积分。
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
            rowKey={(user) => user.id}
            emptyText={m['admin.users.no_users']()}
            search={search}
            onSearchChange={setSearch}
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={!!managingUser}
        onOpenChange={(open) => !open && setManagingUser(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m['admin.users.manage_roles_title']()}</DialogTitle>
            <DialogDescription>
              {m['admin.users.manage_roles_description']()}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 space-y-3 overflow-y-auto py-4">
            {allRoles.map((role) => (
              <label
                key={role.id}
                className="flex cursor-pointer items-center gap-3"
              >
                <Checkbox
                  checked={assignedRoleIds.has(role.id)}
                  onCheckedChange={() => toggleRole(role.id)}
                  disabled={
                    userDetailQuery.isPending || updateRolesMutation.isPending
                  }
                />
                <div>
                  <div className="text-sm font-medium">{role.title}</div>
                  <div className="text-muted-foreground font-mono text-xs">
                    {role.name}
                  </div>
                </div>
              </label>
            ))}
            {userDetailQuery.isError && (
              <p className="text-destructive text-sm">
                {userDetailQuery.error.message}
              </p>
            )}
            {!userDetailQuery.isPending && allRoles.length === 0 && (
              <p className="text-muted-foreground py-4 text-center text-sm">
                {m['admin.roles.no_roles']()}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManagingUser(null)}>
              {m['admin.roles.cancel']()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/users')({
  component: UsersPage,
});
