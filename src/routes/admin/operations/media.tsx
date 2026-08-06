import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { apiGet } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminErrorState,
  AdminForbiddenState,
  AdminLoadingState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import type {
  MediaTaskItem,
  OperationsMediaDetail,
} from '../-operations-types';

const STATUS_CACHE_MS = 30_000;

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? '—'
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function jobStatusLabel(status: string) {
  if (status === 'pending') return '等待处理';
  if (status === 'running') return '处理中';
  if (status === 'succeeded' || status === 'completed') return '已完成';
  if (status === 'failed') return '失败';
  return '其他状态';
}

function jobStatusVariant(status: string) {
  if (status === 'failed') return 'destructive' as const;
  if (status === 'succeeded' || status === 'completed')
    return 'default' as const;
  return 'secondary' as const;
}

const jobColumns: Column<MediaTaskItem>[] = [
  {
    id: 'status',
    header: '状态',
    cell: (item) => (
      <Badge variant={jobStatusVariant(item.status)}>
        {jobStatusLabel(item.status)}
      </Badge>
    ),
  },
  {
    id: 'attempts',
    header: '处理次数',
    cell: (item) => item.attempts,
  },
  {
    id: 'startedAt',
    header: '开始时间',
    cell: (item) => formatDateTime(item.startedAt),
  },
  {
    id: 'updatedAt',
    header: '更新时间',
    cell: (item) => formatDateTime(item.updatedAt),
  },
  {
    id: 'error',
    header: '处理结果',
    cell: (item) =>
      item.status === 'failed' ? (
        <span className="text-destructive text-xs leading-5">处理失败</span>
      ) : (
        '—'
      ),
  },
];

function StatBlock({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        {value.toLocaleString('zh-CN')}
      </p>
    </div>
  );
}

function OperationsMediaPage() {
  const permissionsQuery = useUserPermissions();
  const isAdmin = permissionsQuery.data?.hasManagementRole('admin') ?? false;

  const detailQuery = useQuery({
    queryKey: ['admin-operations-media'],
    queryFn: () => apiGet<OperationsMediaDetail>('/api/admin/operations/media'),
    enabled: isAdmin,
    staleTime: STATUS_CACHE_MS,
    retry: false,
  });

  if (permissionsQuery.data && !isAdmin) {
    return (
      <div className="space-y-6 p-6 lg:p-8">
        <AdminForbiddenState
          title="仅管理员可访问"
          description="媒体处理状态仅对管理员开放。"
        />
      </div>
    );
  }

  const detail = detailQuery.data;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 系统状态"
        title="媒体任务运维详情"
        description="查看媒体处理状态、近期任务和异常情况。"
        action={
          <div className="flex items-center gap-3">
            <Link
              href="/admin/operations"
              className="text-muted-foreground text-sm hover:underline"
            >
              ← 返回系统状态
            </Link>
            <Button
              onClick={() => detailQuery.refetch()}
              disabled={detailQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  'size-4',
                  detailQuery.isFetching && 'animate-spin'
                )}
              />
              刷新
            </Button>
          </div>
        }
      />

      {detailQuery.isPending && (
        <AdminLoadingState label="正在加载媒体任务详情" />
      )}
      {detailQuery.isError && (
        <AdminErrorState
          error={detailQuery.error}
          onRetry={() => detailQuery.refetch()}
          retrying={detailQuery.isFetching}
        />
      )}
      {detailQuery.isSuccess && detail && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatBlock
              label="全部任务"
              value={Object.values(detail.statusCounts).reduce(
                (sum, value) => sum + value,
                0
              )}
            />
            <StatBlock
              label="处理中"
              value={detail.statusCounts.running ?? 0}
            />
            <StatBlock label="长时间未完成" value={detail.stuckJobs.length} />
            <StatBlock
              label="失败任务"
              value={detail.statusCounts.failed ?? 0}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">最近 24 小时统计</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatBlock
                  label="等待处理"
                  value={detail.last24h.pending ?? 0}
                />
                <StatBlock label="处理中" value={detail.last24h.running ?? 0} />
                <StatBlock
                  label="已完成"
                  value={detail.last24h.succeeded ?? 0}
                />
                <StatBlock label="失败" value={detail.last24h.failed ?? 0} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">全部任务状态</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatBlock
                  label="等待处理"
                  value={detail.statusCounts.pending ?? 0}
                />
                <StatBlock
                  label="处理中"
                  value={detail.statusCounts.running ?? 0}
                />
                <StatBlock
                  label="已完成"
                  value={detail.statusCounts.succeeded ?? 0}
                />
                <StatBlock
                  label="失败"
                  value={detail.statusCounts.failed ?? 0}
                />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                长时间未完成的任务（最多 20 条）
              </CardTitle>
            </CardHeader>
            <CardContent>
              {detail.stuckJobs.length ? (
                <DataTable
                  columns={jobColumns}
                  data={detail.stuckJobs}
                  total={detail.stuckJobs.length}
                  page={1}
                  pageSize={Math.max(1, detail.stuckJobs.length)}
                  onPageChange={() => undefined}
                  rowKey={(item) => item.id}
                />
              ) : (
                <p className="text-muted-foreground text-sm">
                  当前没有长时间未完成的任务
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                最近失败任务（最多 20 条）
              </CardTitle>
            </CardHeader>
            <CardContent>
              {detail.failedJobs.length ? (
                <DataTable
                  columns={jobColumns}
                  data={detail.failedJobs}
                  total={detail.failedJobs.length}
                  page={1}
                  pageSize={Math.max(1, detail.failedJobs.length)}
                  onPageChange={() => undefined}
                  rowKey={(item) => item.id}
                />
              ) : (
                <p className="text-muted-foreground text-sm">
                  当前没有失败任务
                </p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/operations/media')({
  component: OperationsMediaPage,
});
