import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  Mail,
  MonitorPlay,
  Receipt,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { apiGet } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import {
  AdminErrorState,
  AdminLoadingState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import type { AdminDashboardOverview } from './-overview-types';

type OverviewCard = {
  title: string;
  icon: LucideIcon;
  value: number | null;
  detail?: string;
  href?: string;
  /** Shows a restrained warning treatment while value > 0. */
  warnWhenPositive?: boolean;
};

function overviewCards(data: AdminDashboardOverview): OverviewCard[] {
  return [
    {
      title: m['admin.overview.pending_reviews'](),
      icon: ClipboardCheck,
      value: data.pendingReviews,
      href: '/admin/grading?status=pending',
      warnWhenPositive: true,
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

// ── overview page ────────────────────────────────────────────────────

function AdminPage() {
  const overviewQuery = useQuery<AdminDashboardOverview>({
    queryKey: ['admin-dashboard-overview'],
    queryFn: () =>
      apiGet<AdminDashboardOverview>('/api/admin/dashboard/overview'),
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
              const hasPending =
                card.warnWhenPositive === true && (card.value ?? 0) > 0;
              const cardBody = (
                <Card
                  className={hasPending ? 'border-amber-300/50' : undefined}
                >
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
              return card.href ? (
                <Link
                  key={card.title}
                  href={card.href}
                  className="focus-visible:ring-ring block rounded-xl outline-none focus-visible:ring-2"
                >
                  {cardBody}
                </Link>
              ) : (
                <div key={card.title}>{cardBody}</div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/')({
  component: AdminPage,
});
