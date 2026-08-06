import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { CheckCircle2, Filter } from 'lucide-react';
import { toast } from 'sonner';

import { validateDateRange } from '@/lib/admin-filters';
import { ApiError, apiGet, apiPost, type PageResult } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { adminAlertSummary } from '@/components/admin/admin-labels';
import {
  AdminErrorState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type AlertStatus = 'open' | 'resolved';
type AlertSeverity = 'info' | 'warning' | 'critical';
type AlertType =
  | 'backup_failure'
  | 'worker_heartbeat'
  | 'media_failure'
  | 'capacity_threshold'
  | 'inquiry_notification_failure';

interface Alert {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  status: AlertStatus;
  detectedAt: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

interface AlertFilters {
  status: '' | AlertStatus;
  severity: '' | AlertSeverity;
  type: '' | AlertType;
  from: string;
  to: string;
}

const EMPTY_FILTERS: AlertFilters = {
  status: '',
  severity: '',
  type: '',
  from: '',
  to: '',
};

const PAGE_SIZE = 20;

function toIso(value: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : date.toISOString();
}

function buildAlertQuery(
  filters: AlertFilters,
  pagination: { page: number; pageSize: number }
) {
  const params = new URLSearchParams({
    page: String(pagination.page),
    pageSize: String(pagination.pageSize),
  });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  return `/api/admin/alerts?${params}`;
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function severityVariant(severity: AlertSeverity) {
  if (severity === 'critical') return 'destructive' as const;
  if (severity === 'warning') return 'secondary' as const;
  return 'outline' as const;
}

function severityLabel(severity: AlertSeverity) {
  return (
    { info: '提示', warning: '警告', critical: '严重' }[severity] ?? '其他级别'
  );
}

function statusLabel(status: AlertStatus) {
  return status === 'open' ? '未解决' : '已解决';
}

function typeLabel(type: AlertType) {
  return (
    {
      backup_failure: '备份失败',
      worker_heartbeat: '后台任务未响应',
      media_failure: '媒体处理连续失败',
      capacity_threshold: '存储容量达到预警',
      inquiry_notification_failure: '留言通知未送达',
    }[type] ?? '其他告警'
  );
}

function statusFilterLabel(status: AlertFilters['status']) {
  return status ? statusLabel(status) : '全部状态';
}

function severityFilterLabel(severity: AlertFilters['severity']) {
  return severity ? severityLabel(severity) : '全部级别';
}

function typeFilterLabel(type: AlertFilters['type']) {
  return type ? typeLabel(type) : '全部类型';
}

function AlertsPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('alerts.write') ?? false;
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] = useState<AlertFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AlertFilters>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [resolvingAlert, setResolvingAlert] = useState<Alert | null>(null);

  const listQuery = useQuery({
    queryKey: ['admin-alerts', page, filters],
    queryFn: () =>
      apiGet<PageResult<Alert>>(
        buildAlertQuery(filters, { page, pageSize: PAGE_SIZE })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const resolveMutation = useMutation({
    mutationFn: (alertId: string) =>
      apiPost(`/api/admin/alerts/${encodeURIComponent(alertId)}/resolve`),
    onSuccess: () => {
      toast.success('告警已解决');
      setResolvingAlert(null);
      queryClient.invalidateQueries({ queryKey: ['admin-alerts'] });
    },
  });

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
      status: draftFilters.status,
      severity: draftFilters.severity,
      type: draftFilters.type,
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

  function openResolveDialog(alert: Alert) {
    resolveMutation.reset();
    setResolvingAlert(alert);
  }

  function retryResolve() {
    if (!resolvingAlert) return;
    if (
      resolveMutation.error instanceof ApiError &&
      resolveMutation.error.isConflict
    ) {
      resolveMutation.reset();
      void queryClient.refetchQueries({ queryKey: ['admin-alerts'] });
      return;
    }
    resolveMutation.mutate(resolvingAlert.id);
  }

  const columns: Column<Alert>[] = [
    {
      id: 'detectedAt',
      header: '发现时间',
      className: 'whitespace-nowrap',
      cell: (alert) => formatDate(alert.detectedAt),
    },
    {
      id: 'severity',
      header: '级别',
      cell: (alert) => (
        <Badge variant={severityVariant(alert.severity)}>
          {severityLabel(alert.severity)}
        </Badge>
      ),
    },
    {
      id: 'status',
      header: '状态',
      cell: (alert) => (
        <Badge variant={alert.status === 'open' ? 'destructive' : 'outline'}>
          {statusLabel(alert.status)}
        </Badge>
      ),
    },
    {
      id: 'type',
      header: '类型',
      cell: (alert) => typeLabel(alert.type),
    },
    {
      id: 'message',
      header: '处理提示',
      className: 'max-w-[360px]',
      cell: (alert) => {
        const summary = adminAlertSummary(alert.type);
        return (
          <span className="block max-w-[360px] truncate" title={summary}>
            {summary}
          </span>
        );
      },
    },
    {
      id: 'resolvedAt',
      header: '解决时间',
      className: 'whitespace-nowrap',
      cell: (alert) => formatDate(alert.resolvedAt),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[88px]',
      cell: (alert) =>
        alert.status === 'open' && canWrite ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 sm:size-8"
            onClick={() => openResolveDialog(alert)}
            disabled={resolveMutation.isPending}
            aria-label="解决告警"
            title="解决告警"
          >
            <CheckCircle2 className="size-4" />
          </Button>
        ) : (
          <span className="text-muted-foreground text-xs">无操作</span>
        ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="系统告警"
        description="查看备份、后台任务、媒体处理、存储容量和留言通知告警；处理后仍会保留记录。"
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="系统告警" />
      )}

      {resolveMutation.error && !resolvingAlert && (
        <AdminErrorState
          error={resolveMutation.error}
          onRetry={retryResolve}
          retrying={resolveMutation.isPending}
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
              <div className="space-y-2">
                <Label htmlFor="alert-status">状态</Label>
                <Select
                  value={draftFilters.status || 'all'}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      status: value === 'all' ? '' : (value as AlertStatus),
                    }))
                  }
                >
                  <SelectTrigger id="alert-status" className="w-full">
                    <SelectValue>
                      {statusFilterLabel(draftFilters.status)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="open">未解决</SelectItem>
                    <SelectItem value="resolved">已解决</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="alert-severity">级别</Label>
                <Select
                  value={draftFilters.severity || 'all'}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      severity: value === 'all' ? '' : (value as AlertSeverity),
                    }))
                  }
                >
                  <SelectTrigger id="alert-severity" className="w-full">
                    <SelectValue>
                      {severityFilterLabel(draftFilters.severity)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部级别</SelectItem>
                    <SelectItem value="info">提示</SelectItem>
                    <SelectItem value="warning">警告</SelectItem>
                    <SelectItem value="critical">严重</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="alert-type">类型</Label>
                <Select
                  value={draftFilters.type || 'all'}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      type: value === 'all' ? '' : (value as AlertType),
                    }))
                  }
                >
                  <SelectTrigger id="alert-type" className="w-full">
                    <SelectValue>
                      {typeFilterLabel(draftFilters.type)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部类型</SelectItem>
                    <SelectItem value="backup_failure">备份失败</SelectItem>
                    <SelectItem value="worker_heartbeat">
                      后台任务未响应
                    </SelectItem>
                    <SelectItem value="media_failure">
                      媒体处理连续失败
                    </SelectItem>
                    <SelectItem value="capacity_threshold">
                      存储容量达到预警
                    </SelectItem>
                    <SelectItem value="inquiry_notification_failure">
                      留言通知未送达
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="alert-from">开始时间</Label>
                <Input
                  id="alert-from"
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
                <Label htmlFor="alert-to">结束时间</Label>
                <Input
                  id="alert-to"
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
            rowKey={(alert) => alert.id}
            columnPreferenceKey="alerts"
            tableLabel="系统告警列表"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
            emptyText="当前筛选范围没有系统告警。"
          />
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(resolvingAlert)}
        onOpenChange={(open) => {
          if (!open && !resolveMutation.isPending) {
            resolveMutation.reset();
            setResolvingAlert(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>解决系统告警</DialogTitle>
            <DialogDescription>
              将告警标记为已解决，不会删除告警记录；发生冲突时保留当前告警并允许重新加载。
            </DialogDescription>
          </DialogHeader>
          {resolveMutation.error && (
            <AdminErrorState
              error={resolveMutation.error}
              onRetry={retryResolve}
              retrying={resolveMutation.isPending}
              title="操作失败"
              compact
            />
          )}
          {resolvingAlert && (
            <dl className="bg-muted/30 grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-[90px_1fr]">
              <dt className="text-muted-foreground">类型</dt>
              <dd>{typeLabel(resolvingAlert.type)}</dd>
              <dt className="text-muted-foreground">级别</dt>
              <dd>{severityLabel(resolvingAlert.severity)}</dd>
              <dt className="text-muted-foreground">处理建议</dt>
              <dd className="break-words">
                {adminAlertSummary(resolvingAlert.type)}
              </dd>
            </dl>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                resolveMutation.reset();
                setResolvingAlert(null);
              }}
              disabled={resolveMutation.isPending}
            >
              取消
            </Button>
            <Button
              onClick={() =>
                resolvingAlert && resolveMutation.mutate(resolvingAlert.id)
              }
              disabled={!resolvingAlert || resolveMutation.isPending}
            >
              <CheckCircle2 className="size-4" />
              {resolveMutation.isPending ? '处理中' : '确认解决'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/alerts')({
  component: AlertsPage,
});
