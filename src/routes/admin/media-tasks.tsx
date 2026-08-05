import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';

import { ApiError, apiGet, apiPost, type PageResult } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminConflictState,
  AdminErrorState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import {
  assertRetryMediaJobResponse,
  formatMediaBytes,
  formatMediaDate,
  normalizeAdminMediaAsset,
  normalizeAdminMediaJob,
  normalizeAdminMediaJobList,
  type AdminMediaAsset,
  type AdminMediaJob,
} from './-media-types';

const PAGE_SIZE = 20;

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
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [assetIdInput, setAssetIdInput] = useState('');
  const [assetId, setAssetId] = useState('');
  const [draftJobId, setDraftJobId] = useState('');
  const [jobId, setJobId] = useState('');
  const [writeError, setWriteError] = useState<Error | null>(null);
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);

  const historyQuery = useQuery({
    queryKey: ['admin-media-jobs', page, status, kind, assetId],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (status) params.set('status', status);
      if (kind) params.set('kind', kind);
      if (assetId) params.set('assetId', assetId);
      return normalizeAdminMediaJobList(
        await apiGet<PageResult<unknown>>(`/api/admin/media-jobs?${params}`)
      );
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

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

  function invalidateMediaViews(jobIds: string[], assetId?: string) {
    for (const id of jobIds) {
      if (id) {
        void queryClient.invalidateQueries({
          queryKey: ['admin-media-job', id],
        });
      }
    }
    void queryClient.invalidateQueries({ queryKey: ['admin-media-jobs'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-media-assets'] });
    void queryClient.invalidateQueries({
      queryKey: ['admin-operations-media'],
    });
    if (assetId) {
      void queryClient.invalidateQueries({
        queryKey: ['admin-media-asset', assetId],
      });
    }
  }

  const retryMutation = useMutation({
    mutationFn: async (id: string) => {
      const result = await apiPost<unknown>(
        `/api/admin/media-jobs/${encodeURIComponent(id)}/retry`
      );
      return assertRetryMediaJobResponse(result, job?.assetId || '');
    },
    onSuccess: (result) => {
      const replacement = result;
      const previousJobId = jobId;
      const relatedAssetId = job?.assetId;
      toast.success('媒体任务已提交重试');
      setWriteError(null);
      setWriteConflict(null);
      setJobId(replacement.id);
      setDraftJobId(replacement.id);
      invalidateMediaViews([previousJobId, replacement.id], relatedAssetId);
    },
    onError: (error: Error) => {
      invalidateMediaViews([jobId], job?.assetId);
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
    invalidateMediaViews([jobId], job?.assetId);
  }

  const canRetry =
    canWrite && job?.status === 'failed' && !retryMutation.isPending;

  const historyColumns: Column<AdminMediaJob>[] = [
    {
      id: 'job',
      header: '任务标识',
      cell: (item) => <span className="text-xs break-all">{item.id}</span>,
    },
    {
      id: 'asset',
      header: '素材标识',
      cell: (item) => <span className="text-xs break-all">{item.assetId}</span>,
    },
    {
      id: 'kind',
      header: '类型',
      cell: (item) => (item.kind === 'transcode' ? '转码' : item.kind),
    },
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
      header: '尝试次数',
      cell: (item) => item.attempts,
    },
    {
      id: 'createdAt',
      header: '创建时间',
      cell: (item) => formatMediaDate(item.createdAt),
    },
    {
      id: 'actions',
      header: '操作',
      cell: (item) => (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraftJobId(item.id);
            setJobId(item.id);
          }}
        >
          查看
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 媒体与运维"
        title="媒体任务"
        description="通过任务标识查询处理进度、重试次数和失败原因。"
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="媒体任务" />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">任务历史</CardTitle>
          <CardDescription>按处理状态和关联素材筛选历史任务。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 md:grid-cols-[180px_180px_minmax(220px,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              setAssetId(assetIdInput.trim());
              setPage(1);
            }}
          >
            <Select
              value={status || 'all'}
              onValueChange={(value) => {
                const next = value ?? 'all';
                setStatus(next === 'all' ? '' : next);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="任务状态筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部任务状态</SelectItem>
                <SelectItem value="pending">等待处理</SelectItem>
                <SelectItem value="running">处理中</SelectItem>
                <SelectItem value="succeeded">已完成</SelectItem>
                <SelectItem value="failed">失败</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={kind || 'all'}
              onValueChange={(value) => {
                const next = value ?? 'all';
                setKind(next === 'all' ? '' : next);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="任务类型筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部任务类型</SelectItem>
                <SelectItem value="transcode">转码</SelectItem>
              </SelectContent>
            </Select>
            <Input
              value={assetIdInput}
              onChange={(event) => setAssetIdInput(event.target.value)}
              placeholder="素材标识"
              aria-label="素材标识"
              maxLength={191}
            />
            <Button type="submit" variant="outline">
              <Search data-icon="inline-start" />
              筛选
            </Button>
          </form>
          <DataTable
            columns={historyColumns}
            data={historyQuery.data?.items ?? []}
            total={historyQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(item) => item.id}
            columnPreferenceKey="media-jobs"
            tableLabel="媒体任务历史"
            emptyText="当前没有符合条件的媒体任务。"
            onRefresh={() => historyQuery.refetch()}
            loading={historyQuery.isFetching}
            error={historyQuery.error}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">查询任务</CardTitle>
          <CardDescription>
            输入任务标识后，可查看处理进度并在需要时重新尝试。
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
                <FieldLabel htmlFor="media-job-id">任务标识</FieldLabel>
                <Input
                  id="media-job-id"
                  value={draftJobId}
                  onChange={(event) => setDraftJobId(event.target.value)}
                  placeholder="输入任务标识"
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
          title="任务操作未完成，请重试"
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
          title="任务暂时无法查询"
        />
      )}
      {job && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                处理任务
                <Badge variant={jobStatusVariant(job.status)}>
                  {jobStatusLabel(job.status)}
                </Badge>
              </CardTitle>
              <CardDescription className="mt-2 break-all">
                任务标识：{job.id} · 任务类型：
                {job.kind === 'transcode' ? '转码' : job.kind}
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
                title="重新处理未完成"
              />
            )}
            <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-[140px_1fr]">
              <dt className="text-muted-foreground">尝试次数</dt>
              <dd>{job.attempts}</dd>
              <dt className="text-muted-foreground">处理占用到期</dt>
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
                  {job.errorMessage || '任务处理未完成，请稍后重试。'}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">
                当前没有更多处理说明。
              </p>
            )}
            <div className="border-t pt-4">
              <h3 className="text-sm font-medium">素材详情</h3>
              {assetQuery.isPending && (
                <div
                  className="mt-3 space-y-2"
                  role="status"
                  aria-busy="true"
                  aria-label="正在加载关联素材详情"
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
                    title="关联素材详情暂时无法打开"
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
        <dt className="text-muted-foreground">文件大小</dt>
        <dd className="min-w-0 break-all">
          {formatMediaBytes(asset.sizeBytes)}
        </dd>
        <dt className="text-muted-foreground">时长</dt>
        <dd>
          {asset.durationSeconds === null ? '—' : `${asset.durationSeconds} 秒`}
        </dd>
        <dt className="text-muted-foreground">更新时间</dt>
        <dd>{formatMediaDate(asset.updatedAt)}</dd>
      </dl>
      {asset.errorMessage && (
        <p className="text-destructive mt-3 text-xs break-words">
          素材处理未完成，请稍后重试。
        </p>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/media-tasks')({
  component: MediaTasksPage,
});
