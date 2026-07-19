import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { MoreHorizontal, ShieldAlert } from 'lucide-react';

import { apiGet, pageQuery, type PageResult } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { AdminPageHeader } from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface User {
  id: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
}

const PAGE_SIZE = 10;

function UsersPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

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
          disabled
          title="角色字段契约尚未冻结"
          aria-label={`暂不可管理 ${user.name || user.email} 的角色`}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title={m['admin.users.title']()}
        description={m['admin.users.description']()}
      />

      <div className="bg-muted/20 flex items-start gap-3 rounded-lg border border-dashed p-4">
        <ShieldAlert className="text-muted-foreground mt-0.5 size-4 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium">部分用户字段等待后端契约</p>
          <p className="text-muted-foreground mt-1 text-sm leading-6">
            当前只展示用户身份字段；status、roles、tags
            的返回字段和角色绑定写入条件冻结后再开放。
          </p>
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
          />
        </CardContent>
      </Card>
    </div>
  );
}

export const Route = createFileRoute('/admin/users')({
  component: UsersPage,
});
