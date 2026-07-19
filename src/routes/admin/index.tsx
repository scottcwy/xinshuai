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
  AdminContractState,
  AdminErrorState,
  AdminLoadingState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const overviewCards: Array<[string, LucideIcon]> = [
  [m['admin.overview.pending_reviews'](), ClipboardCheck],
  [m['admin.overview.unread_inquiries'](), Mail],
  [m['admin.overview.failed_media_jobs'](), MonitorPlay],
  [m['admin.overview.unresolved_alerts'](), AlertTriangle],
  [m['admin.overview.courses_summary'](), BookOpen],
  [m['admin.overview.learners_summary'](), Users],
  [m['admin.overview.orders_summary'](), Receipt],
  [m['admin.overview.storage_summary'](), Database],
];

// ── overview page ────────────────────────────────────────────────────

function AdminPage() {
  const overviewQuery = useQuery({
    queryKey: ['admin-dashboard-overview'],
    queryFn: () => apiGet<unknown>('/api/admin/dashboard/overview'),
    retry: false,
  });

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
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
            {overviewCards.map(([title, Icon]) => (
              <Card key={String(title)}>
                <CardHeader className="flex flex-row items-start justify-between gap-4">
                  <CardTitle className="text-sm leading-5">
                    {String(title)}
                  </CardTitle>
                  <Icon className="text-primary size-4 shrink-0" />
                </CardHeader>
                <CardContent>
                  <p className="text-muted-foreground text-sm">
                    字段契约待接入
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <AdminContractState
            endpoint="/api/admin/dashboard/overview"
            fields="待批改、未读留言、失败媒体任务、未解决告警、课程、学员、订单、三 Bucket 容量摘要"
            errorCodes="待后端定义；沿用 401/403/409 通用 HTTP 契约"
            connected
            onRetry={() => overviewQuery.refetch()}
            retrying={overviewQuery.isFetching}
          />
        </>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/')({
  component: AdminPage,
});
