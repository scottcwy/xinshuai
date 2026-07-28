import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  Database,
  Mail,
  MonitorPlay,
  Receipt,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { apiGet } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import {
  AdminErrorState,
  AdminLoadingState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

import type { AdminDashboardOverview } from './-overview-types';
import {
  formatStorageBytes,
  type AdminStorageCapacity,
} from './-storage-types';

type OverviewCard = {
  title: string;
  icon: LucideIcon;
  value: number | null;
  detail?: string;
};

function overviewCards(data: AdminDashboardOverview): OverviewCard[] {
  return [
    {
      title: m['admin.overview.pending_reviews'](),
      icon: ClipboardCheck,
      value: data.pendingReviews,
    },
    {
      title: m['admin.overview.unread_inquiries'](),
      icon: Mail,
      value: data.unreadInquiries,
    },
    {
      title: m['admin.overview.failed_media_jobs'](),
      icon: MonitorPlay,
      value: data.failedMediaJobs,
    },
    {
      title: m['admin.overview.unresolved_alerts'](),
      icon: AlertTriangle,
      value: data.unresolvedAlerts,
    },
    {
      title: m['admin.overview.courses_summary'](),
      icon: BookOpen,
      value: data.courses?.total ?? null,
      detail: data.courses
        ? `已发布 ${data.courses.published} · 未发布 ${data.courses.unpublished}`
        : undefined,
    },
    {
      title: m['admin.overview.learners_summary'](),
      icon: Users,
      value: data.learners?.total ?? null,
      detail: data.learners
        ? `近 30 天活跃 ${data.learners.activeLast30Days}`
        : undefined,
    },
    {
      title: m['admin.overview.orders_summary'](),
      icon: Receipt,
      value: data.orders?.total ?? null,
      detail: data.orders ? `待确认 ${data.orders.pending}` : undefined,
    },
  ];
}

function StorageSummaryCard({
  query,
}: {
  query: ReturnType<typeof useQuery<AdminStorageCapacity | null>>;
}) {
  if (query.isPending) {
    return (
      <Card role="status" aria-busy="true">
        <CardHeader className="gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-40" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-8 w-28" />
          <span className="sr-only">正在加载存储摘要</span>
        </CardContent>
      </Card>
    );
  }

  if (query.isError) {
    return (
      <AdminErrorState
        compact
        error={query.error}
        onRetry={() => query.refetch()}
        retrying={query.isFetching}
        title="存储摘要加载失败"
      />
    );
  }

  const capacity = query.data;
  if (!capacity) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm leading-5">
            {m['admin.overview.storage_summary']()}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">暂无容量快照</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <CardTitle className="text-sm leading-5">
          {m['admin.overview.storage_summary']()}
        </CardTitle>
        <Database className="text-primary size-4 shrink-0" />
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">
          {formatStorageBytes(capacity.totalBytes)}
        </p>
        <p className="text-muted-foreground mt-1 text-xs">
          预算 {formatStorageBytes(capacity.budgetBytes)}
          {capacity.videoUploadsBlocked
            ? ' · 已阻止视频上传'
            : capacity.stale
              ? ' · 快照已过期'
              : ''}
        </p>
        <dl className="text-muted-foreground mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <div>
            <dt>公开资源</dt>
            <dd className="text-foreground font-medium">
              {formatStorageBytes(capacity.publicAssetsBytes)}
            </dd>
          </div>
          <div>
            <dt>课程媒体</dt>
            <dd className="text-foreground font-medium">
              {formatStorageBytes(capacity.courseMediaBytes)}
            </dd>
          </div>
          <div>
            <dt>附件</dt>
            <dd className="text-foreground font-medium">
              {formatStorageBytes(capacity.attachmentsBytes)}
            </dd>
          </div>
          <div>
            <dt>备份</dt>
            <dd className="text-foreground font-medium">
              {formatStorageBytes(capacity.backupsBytes)}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

// ── overview page ────────────────────────────────────────────────────

function AdminPage() {
  const overviewQuery = useQuery<AdminDashboardOverview>({
    queryKey: ['admin-dashboard-overview'],
    queryFn: () =>
      apiGet<AdminDashboardOverview>('/api/admin/dashboard/overview'),
    retry: false,
  });
  const storageQuery = useQuery<AdminStorageCapacity | null>({
    queryKey: ['admin-storage-capacity'],
    queryFn: () =>
      apiGet<AdminStorageCapacity | null>('/api/admin/storage/capacity'),
    retry: false,
  });

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title={m['admin.overview.title']()}
        description={m['admin.overview.description']()}
      />

      {overviewQuery.isPending && <AdminLoadingState label="正在加载概览" />}
      {overviewQuery.isError && (
        <AdminErrorState
          error={overviewQuery.error}
          onRetry={() => overviewQuery.refetch()}
          retrying={overviewQuery.isFetching}
        />
      )}
      {overviewQuery.isSuccess && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {overviewCards(overviewQuery.data).map((card) => {
              const Icon = card.icon;
              return (
                <Card key={card.title}>
                  <CardHeader className="flex flex-row items-start justify-between gap-4">
                    <CardTitle className="text-sm leading-5">
                      {card.title}
                    </CardTitle>
                    <Icon className="text-primary size-4 shrink-0" />
                  </CardHeader>
                  <CardContent>
                    <p className="text-2xl font-semibold tabular-nums">
                      {card.value == null
                        ? '无权查看'
                        : card.value.toLocaleString('zh-CN')}
                    </p>
                    {card.detail && (
                      <p className="text-muted-foreground mt-1 text-xs">
                        {card.detail}
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
            <StorageSummaryCard query={storageQuery} />
          </div>
        </>
      )}
      {!overviewQuery.isSuccess && <StorageSummaryCard query={storageQuery} />}
    </div>
  );
}

export const Route = createFileRoute('/admin/')({
  component: AdminPage,
});
