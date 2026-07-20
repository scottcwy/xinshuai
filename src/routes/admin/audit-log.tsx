import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Download, Filter } from 'lucide-react';
import { toast } from 'sonner';

import { validateDateRange } from '@/lib/admin-filters';
import { apiDownload, apiGet, type PageResult } from '@/lib/api-client';
import {
  AdminErrorState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface AuditFilters {
  action: string;
  resourceType: string;
  resourceId: string;
  actorId: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: AuditFilters = {
  action: '',
  resourceType: '',
  resourceId: '',
  actorId: '',
  from: '',
  to: '',
};

const PAGE_SIZE = 20;

function toIso(value: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : date.toISOString();
}

function buildAuditQuery(
  filters: AuditFilters,
  pagination?: { page: number; pageSize: number },
  endpoint = '/api/admin/audit-logs'
) {
  const params = new URLSearchParams();
  if (pagination) {
    params.set('page', String(pagination.page));
    params.set('pageSize', String(pagination.pageSize));
  }

  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }

  return `${endpoint}?${params}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function formatJson(value: unknown) {
  if (value == null) return '—';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return '无法展示';
  }
}

function AuditLogPage() {
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const listQuery = useQuery({
    queryKey: ['admin-audit-logs', page, filters],
    queryFn: () =>
      apiGet<PageResult<AuditLog>>(
        buildAuditQuery(filters, { page, pageSize: PAGE_SIZE })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      apiDownload(
        buildAuditQuery(filters, undefined, '/api/admin/exports/audit-logs.csv')
      ),
    onSuccess: ({ blob, filename }) => {
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename || 'audit-logs.csv';
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setExportOpen(false);
      toast.success('审计日志已导出');
    },
  });

  function openExportDialog() {
    exportMutation.reset();
    setExportOpen(true);
  }

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dateRangeError = validateDateRange(
      draftFilters.from,
      draftFilters.to
    );
    if (dateRangeError) {
      setFilterError(dateRangeError);
      return;
    }

    setFilterError(null);
    setPage(1);
    setFilters({
      action: draftFilters.action.trim(),
      resourceType: draftFilters.resourceType.trim(),
      resourceId: draftFilters.resourceId.trim(),
      actorId: draftFilters.actorId.trim(),
      from: toIso(draftFilters.from),
      to: toIso(draftFilters.to),
    });
  }

  function clearFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setFilterError(null);
    setPage(1);
  }

  const columns: Column<AuditLog>[] = [
    {
      id: 'createdAt',
      header: '时间',
      className: 'whitespace-nowrap',
      cell: (log) => formatDate(log.createdAt),
    },
    {
      id: 'action',
      header: '操作',
      className: 'max-w-[180px] break-all font-mono text-xs',
      cell: (log) => log.action,
    },
    {
      id: 'resourceType',
      header: '对象类型',
      cell: (log) => log.resourceType,
    },
    {
      id: 'resourceId',
      header: '对象 ID',
      className: 'max-w-[180px] break-all font-mono text-xs',
      cell: (log) => log.resourceId || '—',
    },
    {
      id: 'actorId',
      header: '操作者 ID',
      className: 'max-w-[180px] break-all font-mono text-xs',
      cell: (log) => log.actorId || '—',
    },
    {
      id: 'beforeJson',
      header: '变更前',
      className: 'max-w-[280px]',
      cell: (log) => {
        const value = formatJson(log.beforeJson);
        return (
          <span
            className="block max-w-[280px] truncate font-mono text-xs"
            title={value}
          >
            {value}
          </span>
        );
      },
    },
    {
      id: 'afterJson',
      header: '变更后',
      className: 'max-w-[280px]',
      cell: (log) => {
        const value = formatJson(log.afterJson);
        return (
          <span
            className="block max-w-[280px] truncate font-mono text-xs"
            title={value}
          >
            {value}
          </span>
        );
      },
    },
    {
      id: 'ip',
      header: 'IP',
      className: 'max-w-[160px] break-all font-mono text-xs',
      cell: (log) => log.ip || '—',
    },
    {
      id: 'userAgent',
      header: 'User-Agent',
      className: 'max-w-[260px]',
      cell: (log) => (
        <span
          className="block max-w-[260px] truncate text-xs"
          title={log.userAgent || undefined}
        >
          {log.userAgent || '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title="审计日志"
        description="只读查询管理操作、对象变化、操作者和导出记录。"
        action={
          <Button
            variant="outline"
            onClick={openExportDialog}
            disabled={exportMutation.isPending}
          >
            <Download className="size-4" />
            导出当前筛选
          </Button>
        }
      />

      {exportMutation.error && !exportOpen && (
        <AdminErrorState
          error={exportMutation.error}
          onRetry={() => exportMutation.mutate()}
          retrying={exportMutation.isPending}
          title="操作失败"
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">筛选条件</CardTitle>
        </CardHeader>
        <CardContent>
          {filterError && (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {filterError}
            </p>
          )}
          <form className="space-y-4" onSubmit={applyFilters}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['action', '操作'],
                ['resourceType', '对象类型'],
                ['resourceId', '对象 ID'],
                ['actorId', '操作者 ID'],
              ].map(([name, label]) => (
                <div key={name} className="space-y-2">
                  <Label htmlFor={`audit-${name}`}>{label}</Label>
                  <Input
                    id={`audit-${name}`}
                    value={draftFilters[name as keyof AuditFilters]}
                    onChange={(event) =>
                      setDraftFilters((current) => ({
                        ...current,
                        [name]: event.target.value,
                      }))
                    }
                  />
                </div>
              ))}
              <div className="space-y-2">
                <Label htmlFor="audit-from">开始时间</Label>
                <Input
                  id="audit-from"
                  type="datetime-local"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      from: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="audit-to">结束时间</Label>
                <Input
                  id="audit-to"
                  type="datetime-local"
                  value={draftFilters.to}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      to: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">
                <Filter className="size-4" />
                应用筛选
              </Button>
              <Button type="button" variant="outline" onClick={clearFilters}>
                清空
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            total={listQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(log) => log.id}
            columnPreferenceKey="audit-logs"
            tableLabel="审计日志列表"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
            emptyText="当前筛选范围没有审计记录。"
          />
        </CardContent>
      </Card>

      <Dialog
        open={exportOpen}
        onOpenChange={(open) => {
          if (open) exportMutation.reset();
          setExportOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>导出当前筛选</DialogTitle>
            <DialogDescription>
              导出审计日志当前筛选结果，服务端会记录本次导出审计。
            </DialogDescription>
          </DialogHeader>
          {exportMutation.error && (
            <AdminErrorState
              error={exportMutation.error}
              onRetry={() => exportMutation.mutate()}
              retrying={exportMutation.isPending}
              title="操作失败"
              compact
            />
          )}
          <dl className="bg-muted/30 grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-[100px_1fr]">
            <dt className="text-muted-foreground">资源</dt>
            <dd>审计日志</dd>
            <dt className="text-muted-foreground">当前筛选</dt>
            <dd className="break-all">
              {Object.values(filters).some(Boolean)
                ? Object.entries(filters)
                    .filter(([, value]) => value)
                    .map(([key, value]) => `${key}=${value}`)
                    .join('；')
                : '全部记录'}
            </dd>
            <dt className="text-muted-foreground">固定字段</dt>
            <dd className="font-mono text-xs break-all">
              id, actorId, action, resourceType, resourceId, beforeJson,
              afterJson, ip, userAgent, createdAt
            </dd>
          </dl>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExportOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
            >
              <Download className="size-4" />
              {exportMutation.isPending ? '导出中' : '确认导出'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/audit-log')({
  component: AuditLogPage,
});
