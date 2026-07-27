import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';

import { ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminConflictState,
  AdminErrorState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

import {
  formatMediaBytes,
  formatMediaDate,
  normalizeAdminMediaAsset,
  normalizeAdminMediaJob,
  type AdminMediaAsset,
  type AdminMediaJob,
} from './-media-types';

function jobStatusLabel(status: string) {
  if (status === 'pending') return '等待处理';
  if (status === 'running') return '处理中';
  if (status === 'succeeded' || status === 'completed') return '已完成';
  if (status === 'failed') return '失败';
  return status || '未知';
}

function jobStatusVariant(status: string) {
  if (status === 'failed') return 'destructive' as const;
  if (status === 'succeeded' || status === 'completed')
    return 'default' as const;
  return 'secondary' as const;
}

function MediaTasksPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite = permissionsQuery.data?.hasPermission('media.write') ?? false;
  const [draftJobId, setDraftJobId] = useState('');
  const [jobId, setJobId] = useState('');
  const [writeError, setWriteError] = useState<Error | null>(null);
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);

  const jobQuery = useQuery({
    queryKey: ['admin-media-job', jobId],
    queryFn: async () =>
      normalizeAdminMediaJob(
        await apiGet<unknown>(
          `/api/admin/media-jobs/${encodeURIComponent(jobId)}`
        )
      ),
    enabled: Boolean(jobId),
    retry: false,
  });

  const job = jobQuery.data;
  const assetQuery = useQuery({
    queryKey: ['admin-media-asset', job?.assetId],
    queryFn: async () =>
      normalizeAdminMediaAsset(
        await apiGet<unknown>(
          `/api/admin/media-assets/${encodeURIComponent(job!.assetId)}`
        )
      ),
    enabled: Boolean(job?.assetId),
    retry: false,
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      apiPost<unknown>(`/api/admin/media-jobs/${encodeURIComponent(id)}/retry`),
    onSuccess: () => {
      toast.success('媒体任务已提交重试');
      setWriteError(null);
      setWriteConflict(null);
      void queryClient.invalidateQueries({
        queryKey: ['admin-media-job', jobId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['admin-media-asset', job?.assetId],
      });
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.isConflict) {
        setWriteConflict(error);
        setWriteError(null);
      } else {
        setWriteError(error);
      }
    },
  });

  function submitSearch() {
    setWriteError(null);
    setWriteConflict(null);
    setJobId(draftJobId.trim());
  }

  function reloadAfterConflict() {
    setWriteConflict(null);
    retryMutation.reset();
    void jobQuery.refetch();
  }

  const canRetry =
    canWrite && job?.status === 'failed' && !retryMutation.isPending;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 媒体与运维"
        title="媒体任务"
        description="按任务 ID查询处理状态、租约、尝试次数和脱敏错误；当前 API 未提供全量任务列表。"
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="媒体任务" />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">查询任务</CardTitle>
          <CardDescription>
            查询只访问
            `/api/admin/media-jobs/:jobId`，不会猜测或加载不存在的任务列表接口。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              submitSearch();
            }}
          >
            <div className="min-w-0 flex-1">
              <Field>
                <FieldLabel htmlFor="media-job-id">任务 ID</FieldLabel>
                <Input
                  id="media-job-id"
                  value={draftJobId}
                  onChange={(event) => setDraftJobId(event.target.value)}
                  placeholder="输入 media job ID"
                />
              </Field>
            </div>
            <Button
              type="submit"
              className="min-h-11 sm:min-h-8"
              disabled={!draftJobId.trim() || jobQuery.isFetching}
            >
              <Search className="size-4" />
              查询任务
            </Button>
          </form>
        </CardContent>
      </Card>

      {writeConflict && (
        <AdminConflictState
          message={writeConflict.message}
          onReload={reloadAfterConflict}
          retrying={jobQuery.isFetching}
        />
      )}
      {writeError && (
        <AdminErrorState
          error={writeError}
          onRetry={() => jobId && retryMutation.mutate(jobId)}
          retrying={retryMutation.isPending}
          title="任务操作失败"
        />
      )}

      {jobId && jobQuery.isPending && (
        <Card role="status" aria-busy="true">
          <CardContent className="space-y-3 pt-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-24 w-full" />
            <span className="sr-only">正在查询媒体任务</span>
          </CardContent>
        </Card>
      )}
      {jobQuery.isError && (
        <AdminErrorState
          error={jobQuery.error}
          onRetry={() => jobQuery.refetch()}
          retrying={jobQuery.isFetching}
          title="查询媒体任务失败"
        />
      )}
      {job && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                任务 {job.id}
                <Badge variant={jobStatusVariant(job.status)}>
                  {jobStatusLabel(job.status)}
                </Badge>
              </CardTitle>
              <CardDescription className="mt-2 break-all">
                资产 ID：{job.assetId} · 类型：{job.kind}
              </CardDescription>
            </div>
            {canWrite && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => retryMutation.mutate(job.id)}
                disabled={!canRetry}
                title={
                  job.status === 'failed'
                    ? '重试失败任务'
                    : '只有失败任务可重试'
                }
              >
                <RefreshCw
                  className={
                    retryMutation.isPending
                      ? 'animate-spin motion-reduce:animate-none'
                      : undefined
                  }
                />
                {retryMutation.isPending ? '重试中' : '人工重试'}
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {retryMutation.error && (
              <AdminErrorState
                compact
                error={retryMutation.error}
                onRetry={() => retryMutation.mutate(job.id)}
                retrying={retryMutation.isPending}
                title="人工重试失败"
              />
            )}
            <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-[140px_1fr]">
              <dt className="text-muted-foreground">尝试次数</dt>
              <dd>{job.attempts}</dd>
              <dt className="text-muted-foreground">租约到期</dt>
              <dd>{formatMediaDate(job.leaseExpiresAt)}</dd>
              <dt className="text-muted-foreground">开始时间</dt>
              <dd>{formatMediaDate(job.startedAt)}</dd>
              <dt className="text-muted-foreground">完成时间</dt>
              <dd>{formatMediaDate(job.finishedAt)}</dd>
              <dt className="text-muted-foreground">创建时间</dt>
              <dd>{formatMediaDate(job.createdAt)}</dd>
              <dt className="text-muted-foreground">更新时间</dt>
              <dd>{formatMediaDate(job.updatedAt)}</dd>
            </dl>
            {job.errorCode || job.errorMessage ? (
              <div className="bg-destructive/5 border-destructive/30 flex min-w-0 gap-3 rounded-md border p-3 text-sm">
                <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
                <p className="min-w-0 break-words">
                  {job.errorCode && <strong>{job.errorCode}</strong>}
                  {job.errorCode && job.errorMessage ? '：' : ''}
                  {job.errorMessage || '任务失败，后端未提供更多错误说明。'}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">
                当前没有脱敏错误信息。
              </p>
            )}
            <div className="border-t pt-4">
              <h3 className="text-sm font-medium">资产详情</h3>
              {assetQuery.isPending && (
                <div
                  className="mt-3 space-y-2"
                  role="status"
                  aria-busy="true"
                  aria-label="正在加载关联资产详情"
                >
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-16 w-full" />
                </div>
              )}
              {assetQuery.isError && (
                <div className="mt-3">
                  <AdminErrorState
                    compact
                    error={assetQuery.error}
                    onRetry={() => assetQuery.refetch()}
                    retrying={assetQuery.isFetching}
                    title="关联资产详情加载失败"
                  />
                </div>
              )}
              {assetQuery.isSuccess && <AssetSummary asset={assetQuery.data} />}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function AssetSummary({ asset }: { asset: AdminMediaAsset }) {
  return (
    <div className="bg-muted/20 mt-3 rounded-md border p-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm font-medium break-words">
          {asset.title || asset.originalName || asset.id}
        </p>
        <Badge
          variant={
            asset.status === 'ready'
              ? 'default'
              : asset.status === 'failed'
                ? 'destructive'
                : 'secondary'
          }
        >
          {asset.status === 'processing'
            ? '处理中'
            : asset.status === 'ready'
              ? '就绪'
              : '失败'}
        </Badge>
      </div>
      <dl className="mt-3 grid min-w-0 gap-2 text-xs sm:grid-cols-[80px_1fr]">
        <dt className="text-muted-foreground">文件</dt>
        <dd className="min-w-0 break-words">{asset.originalName || '—'}</dd>
        <dt className="text-muted-foreground">MIME / 大小</dt>
        <dd className="min-w-0 break-all">
          {asset.mimeType || '—'} · {formatMediaBytes(asset.sizeBytes)}
        </dd>
        <dt className="text-muted-foreground">时长</dt>
        <dd>
          {asset.durationSeconds === null ? '—' : `${asset.durationSeconds} 秒`}
        </dd>
        <dt className="text-muted-foreground">更新时间</dt>
        <dd>{formatMediaDate(asset.updatedAt)}</dd>
      </dl>
      {asset.errorCode && (
        <p className="text-destructive mt-3 text-xs break-words">
          {asset.errorCode}
          {asset.errorMessage ? `：${asset.errorMessage}` : ''}
        </p>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/media-tasks')({
  component: MediaTasksPage,
});
