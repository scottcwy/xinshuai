import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  Activity,
  AlertTriangle,
  CircleOff,
  Database,
  HardDrive,
  MonitorPlay,
  RefreshCw,
  Server,
  type LucideIcon,
} from 'lucide-react';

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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import type { MonitoringSection, OperationsStatus } from '../-operations-types';

const STATUS_CACHE_MS = 30_000;

function formatDateTime(value: string | number | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? '—'
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function formatBytes(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const gb = value / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function sectionTone(section: MonitoringSection | undefined) {
  if (!section) return { label: '未知', variant: 'outline' as const };
  if (!section.ok) return { label: '不可用', variant: 'destructive' as const };
  if (section.stale) return { label: '过期', variant: 'secondary' as const };
  return { label: '正常', variant: 'default' as const };
}

function SectionCard({
  title,
  icon: Icon,
  section,
  children,
  action,
}: {
  title: string;
  icon: LucideIcon;
  section: MonitoringSection | undefined;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const tone = sectionTone(section);
  return (
    <Card className="flex min-h-48 flex-col">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Icon className="text-primary mt-0.5 size-4 shrink-0" />
          <CardTitle className="text-sm leading-5">{title}</CardTitle>
        </div>
        <Badge variant={tone.variant} role="status">
          {tone.label}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {!section ? (
          <p className="text-muted-foreground text-sm">没有数据</p>
        ) : !section.ok ? (
          <div className="flex items-start gap-2" role="alert">
            <CircleOff className="text-destructive mt-0.5 size-4 shrink-0" />
            <p className="text-sm leading-6">
              {section.error || '数据源不可用'}
            </p>
          </div>
        ) : (
          children
        )}
        {action && <div className="mt-auto pt-2">{action}</div>}
        {section && (
          <p className="text-muted-foreground mt-auto border-t pt-2 text-xs leading-5">
            来源：{section.source} · 采集：{formatDateTime(section.collectedAt)}
            {section.stale ? ' · 数据已过期' : ''}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ValueRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="min-w-0 text-right font-medium tabular-nums">
        {value}
      </span>
    </div>
  );
}

function OperationsPage() {
  const permissionsQuery = useUserPermissions();
  const isAdmin = permissionsQuery.data?.hasManagementRole('admin') ?? false;

  const statusQuery = useQuery({
    queryKey: ['admin-operations-status'],
    queryFn: () => apiGet<OperationsStatus>('/api/admin/operations/status'),
    enabled: isAdmin,
    staleTime: STATUS_CACHE_MS,
    retry: false,
  });

  if (permissionsQuery.data && !isAdmin) {
    return (
      <div className="space-y-6 p-6 lg:p-8">
        <AdminForbiddenState
          title="仅管理员可访问"
          description="系统状态与运维监控仅对真实 admin 角色开放，教师与学员不可访问。"
        />
      </div>
    );
  }

  const status = statusQuery.data;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 系统状态"
        title="系统状态与运维监控"
        description="只展示真实项目数据。任一数据源失败不会影响其他分区；每项数据都显示来源、采集时间与过期状态。"
        action={
          <div className="flex items-center gap-3">
            <span className="text-muted-foreground hidden text-xs sm:inline">
              缓存 {STATUS_CACHE_MS / 1000} 秒 · 上次更新{' '}
              {formatDateTime(statusQuery.dataUpdatedAt)}
            </span>
            <Button
              onClick={() => statusQuery.refetch()}
              disabled={statusQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  'size-4',
                  statusQuery.isFetching && 'animate-spin'
                )}
              />
              刷新
            </Button>
          </div>
        }
      />

      {statusQuery.isPending && <AdminLoadingState label="正在加载系统状态" />}
      {statusQuery.isError && (
        <AdminErrorState
          error={statusQuery.error}
          onRetry={() => statusQuery.refetch()}
          retrying={statusQuery.isFetching}
        />
      )}
      {statusQuery.isSuccess && status && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <SectionCard
            title="应用"
            icon={Server}
            section={status.app}
            action={
              <Badge
                variant={status.app.data?.ready ? 'default' : 'destructive'}
              >
                {status.app.data?.ready ? '就绪' : '未就绪'}
              </Badge>
            }
          >
            <div className="space-y-2">
              <ValueRow label="版本" value={status.app.data?.version || '—'} />
              <ValueRow
                label="Node 运行时"
                value={status.app.data?.nodeVersion || '—'}
              />
              <ValueRow
                label="启动时间"
                value={formatDateTime(status.app.data?.startedAt)}
              />
              <ValueRow
                label="运行时长"
                value={`${status.app.data?.uptimeSeconds ?? 0} 秒`}
              />
              {status.app.data?.readyIssues.length ? (
                <p className="text-destructive text-xs leading-5">
                  就绪检查未通过：{status.app.data.readyIssues.join('；')}
                </p>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard title="数据库" icon={Database} section={status.database}>
            <div className="space-y-2">
              <ValueRow
                label="连接"
                value={status.database.data?.connected ? '正常' : '断开'}
              />
              <ValueRow
                label="探测耗时"
                value={`${status.database.data?.probeMs ?? '—'} ms`}
              />
              <ValueRow
                label="当前连接数"
                value={status.database.data?.currentConnections ?? '不可用'}
              />
              <ValueRow
                label="最大连接数"
                value={status.database.data?.maxConnections ?? '不可用'}
              />
              <ValueRow
                label="应用连接池上限"
                value={status.database.data?.poolLimit ?? '—'}
              />
              {status.database.data?.connectionStatsUnavailable ? (
                <p className="text-muted-foreground text-xs leading-5">
                  连接统计：{status.database.data.connectionStatsUnavailable}
                </p>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard
            title="媒体任务"
            icon={MonitorPlay}
            section={status.media}
            action={
              <Link
                href="/admin/operations/media"
                className="text-primary text-sm font-medium hover:underline"
              >
                查看媒体任务详情 →
              </Link>
            }
          >
            <div className="space-y-2">
              <ValueRow
                label="失败任务"
                value={status.media.data?.failedCount ?? '—'}
              />
              <ValueRow
                label="卡住任务"
                value={status.media.data?.stuckCount ?? '—'}
              />
              <ValueRow
                label="处理中"
                value={status.media.data?.statusCounts.running ?? '—'}
              />
              <ValueRow
                label="等待处理"
                value={status.media.data?.statusCounts.pending ?? '—'}
              />
              <ValueRow
                label="24 小时失败"
                value={status.media.data?.last24h.failed ?? '—'}
              />
            </div>
          </SectionCard>

          <SectionCard
            title="Media Worker 心跳"
            icon={Activity}
            section={status.worker}
          >
            <div className="space-y-2">
              <ValueRow
                label="状态"
                value={
                  status.worker.data?.present
                    ? status.worker.data.stale
                      ? '心跳过期'
                      : '在线'
                    : '无心跳记录'
                }
              />
              <ValueRow
                label="Worker ID"
                value={
                  <span className="text-xs break-all">
                    {status.worker.data?.workerId || '—'}
                  </span>
                }
              />
              <ValueRow
                label="最后在线"
                value={formatDateTime(status.worker.data?.lastSeenAt)}
              />
              <ValueRow
                label="过期阈值"
                value={`${status.worker.data?.staleAfterSeconds ?? 90} 秒`}
              />
            </div>
          </SectionCard>

          <SectionCard
            title="对象存储容量"
            icon={HardDrive}
            section={status.capacity}
          >
            {status.capacity.data?.present ? (
              <div className="space-y-2">
                <ValueRow
                  label="快照时间"
                  value={formatDateTime(status.capacity.data.collectedAt)}
                />
                <ValueRow
                  label="总量"
                  value={formatBytes(status.capacity.data.totalBytes)}
                />
                <ValueRow
                  label="业务占用"
                  value={formatBytes(status.capacity.data.businessBytes)}
                />
                <ValueRow
                  label="备份占用"
                  value={formatBytes(status.capacity.data.backupsBytes)}
                />
                <ValueRow
                  label="使用占比"
                  value={`${((status.capacity.data.totalRatio ?? 0) * 100).toFixed(1)}%`}
                />
                {status.capacity.data.remainingBytes != null && (
                  <ValueRow
                    label="存储剩余"
                    value={`${formatBytes(status.capacity.data.remainingBytes)}（${(
                      (status.capacity.data.remainingRatio ?? 0) * 100
                    ).toFixed(1)}%）`}
                  />
                )}
              </div>
            ) : (
              <div className="text-sm leading-6">
                <p>暂无容量快照</p>
                {status.capacity.data?.reason &&
                status.capacity.data.reason !== '暂无容量快照' ? (
                  <p className="text-muted-foreground mt-1 text-xs">
                    {status.capacity.data.reason}
                  </p>
                ) : null}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="系统告警"
            icon={AlertTriangle}
            section={status.alerts}
            action={
              <Link
                href="/admin/alerts"
                className="text-primary text-sm font-medium hover:underline"
              >
                查看全部告警 →
              </Link>
            }
          >
            <div className="space-y-2">
              <ValueRow
                label="未解决"
                value={status.alerts.data?.openTotal ?? '—'}
              />
              <ValueRow
                label="严重"
                value={status.alerts.data?.openBySeverity.critical ?? '—'}
              />
              <ValueRow
                label="警告"
                value={status.alerts.data?.openBySeverity.warning ?? '—'}
              />
              {status.alerts.data?.recent.length ? (
                <ul className="text-muted-foreground space-y-1 text-xs leading-5">
                  {status.alerts.data.recent.slice(0, 3).map((alert) => (
                    <li key={alert.id} className="truncate">
                      {formatDateTime(alert.detectedAt)} · {alert.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/operations/')({
  component: OperationsPage,
});
