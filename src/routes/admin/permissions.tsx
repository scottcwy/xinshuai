import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { apiGet, pageQuery, type PageResult } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { AdminPageHeader } from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Card, CardContent } from '@/components/ui/card';

import {
  normalizeAdminPermission,
  type AdminPermission,
} from './-identity-types';

type Permission = AdminPermission;

const PAGE_SIZE = 20;

function PermissionsPage() {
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

  const permissionsQuery = useQuery({
    queryKey: ['admin-permissions', page, debouncedSearch],
    queryFn: async () => {
      const result = await apiGet<PageResult<Permission>>(
        pageQuery('/api/admin/permissions', {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
        })
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminPermission),
      };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const columns: Column<Permission>[] = [
    {
      id: 'code',
      header: m['admin.permissions.code_col'](),
      className: 'max-w-[260px] break-all font-mono text-xs',
      cell: (permission) => permission.code,
    },
    {
      id: 'resource',
      header: m['admin.permissions.resource_col'](),
      cell: (permission) => permission.resource,
    },
    {
      id: 'action',
      header: m['admin.permissions.action_col'](),
      cell: (permission) => permission.action,
    },
    {
      id: 'title',
      header: m['admin.permissions.title_col'](),
      cell: (permission) => (
        <span className="font-medium">{permission.title}</span>
      ),
    },
    {
      id: 'description',
      header: '说明',
      cell: (permission) => (
        <span className="text-muted-foreground">
          {permission.description || '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title={m['admin.permissions.title']()}
        description="权限码由代码和迁移注册，Dashboard 只读展示，不提供权限码创建、修改或删除。"
      />
      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={permissionsQuery.data?.items ?? []}
            total={permissionsQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(permission) => permission.code}
            columnPreferenceKey="permissions"
            tableLabel="权限码列表"
            search={search}
            onSearchChange={setSearch}
            onRefresh={() => permissionsQuery.refetch()}
            loading={permissionsQuery.isFetching}
            error={permissionsQuery.error}
            emptyText={m['admin.permissions.no_permissions']()}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export const Route = createFileRoute('/admin/permissions')({
  component: PermissionsPage,
});
