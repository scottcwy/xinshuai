import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, Database, HardDrive, RefreshCw } from 'lucide-react';

import { apiGet } from '@/lib/api-client';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoadingState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Progress,
  ProgressIndicator,
  ProgressTrack,
} from '@/components/ui/progress';

import {
  formatStorageBytes,
  type AdminStorageCapacity,
} from './-storage-types';

type StorageCapacity = AdminStorageCapacity;

const bucketCards: Array<{
  key: keyof Pick<
    StorageCapacity,
    | 'publicAssetsBytes'
    | 'courseMediaBytes'
    | 'attachmentsBytes'
    | 'backupsBytes'
  >;
  label: string;
  description: string;
}> = [
  {
    key: 'publicAssetsBytes',
    label: '公开资源',
    description: '官网图片和公开媒体',
  },
  {
    key: 'courseMediaBytes',
    label: '课程媒体',
    description: '课程视频与播放产物',
  },
  {
    key: 'attachmentsBytes',
    label: '附件',
    description: '学员提交附件',
  },
  {
    key: 'backupsBytes',
    label: '备份',
    description: '独立备份资源',
  },
];

function formatBytes(value: number) {
  return formatStorageBytes(value);
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function ratio(value: number, total: number) {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, (value / total) * 100));
}

function capacityStatus(capacity: StorageCapacity) {
  if (capacity.videoUploadsBlocked) {
    return { label: '视频上传已暂停', variant: 'destructive' as const };
  }
  if (capacity.totalBytes >= capacity.warningThresholdBytes) {
    return { label: '已达到容量预警', variant: 'secondary' as const };
  }
  return { label: '容量正常', variant: 'outline' as const };
}

function StoragePage() {
  const capacityQuery = useQuery({
    queryKey: ['admin-storage-capacity'],
    queryFn: () =>
      apiGet<StorageCapacity | null>('/api/admin/storage/capacity'),
    retry: false,
  });

  const capacity = capacityQuery.data;
  const status = capacity ? capacityStatus(capacity) : null;
  const budgetRatio = capacity
    ? ratio(capacity.totalBytes, capacity.budgetBytes)
    : 0;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 媒体与运维"
        title="存储容量"
        description="查看公开资源、课程媒体、附件和备份的容量使用情况，以及视频上传阈值。"
        action={
          <Button
            variant="outline"
            size="icon"
            onClick={() => capacityQuery.refetch()}
            disabled={capacityQuery.isFetching}
            aria-label="刷新存储容量"
            title="刷新存储容量"
          >
            <RefreshCw
              className={
                capacityQuery.isFetching
                  ? 'animate-spin motion-reduce:animate-none'
                  : undefined
              }
            />
          </Button>
        }
      />

      {capacityQuery.isPending && (
        <AdminLoadingState label="正在加载存储容量" />
      )}
      {capacityQuery.isError && (
        <AdminErrorState
          error={capacityQuery.error}
          onRetry={() => capacityQuery.refetch()}
          retrying={capacityQuery.isFetching}
          title="容量数据暂时无法加载"
        />
      )}
      {capacityQuery.isSuccess && !capacity && (
        <AdminEmptyState
          title="容量数据暂不可用"
          description="暂时没有可展示的容量数据，请刷新后重试。"
          action={
            <Button
              variant="outline"
              onClick={() => capacityQuery.refetch()}
              disabled={capacityQuery.isFetching}
            >
              重新加载
            </Button>
          }
        />
      )}
      {capacity && status && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {bucketCards.map((bucket) => (
              <Card key={bucket.key}>
                <CardHeader className="flex flex-row items-start justify-between gap-4">
                  <div className="min-w-0">
                    <CardTitle className="text-base">{bucket.label}</CardTitle>
                    <p className="text-muted-foreground mt-1 text-xs leading-5">
                      {bucket.description}
                    </p>
                  </div>
                  <HardDrive className="text-primary size-4 shrink-0" />
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-semibold tabular-nums">
                    {formatBytes(capacity[bucket.key])}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Database className="text-primary size-4" />
                  合计容量
                </CardTitle>
                <p className="text-muted-foreground mt-1 text-sm">
                  总预算 {formatBytes(capacity.budgetBytes)}
                </p>
              </div>
              <Badge variant={status.variant}>{status.label}</Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">
                    {formatBytes(capacity.totalBytes)} /{' '}
                    {formatBytes(capacity.budgetBytes)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {budgetRatio.toFixed(1)}%
                  </span>
                </div>
                <Progress value={budgetRatio} aria-label="总容量使用比例">
                  <ProgressTrack>
                    <ProgressIndicator
                      className={
                        capacity.videoUploadsBlocked
                          ? 'bg-destructive'
                          : undefined
                      }
                    />
                  </ProgressTrack>
                </Progress>
              </div>

              <div className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
                <ThresholdRow
                  label="预警阈值"
                  value={capacity.warningThresholdBytes}
                  total={capacity.totalBytes}
                  reached={
                    capacity.totalBytes >= capacity.warningThresholdBytes
                  }
                />
                <ThresholdRow
                  label="视频上传暂停阈值"
                  value={capacity.videoBlockThresholdBytes}
                  total={capacity.totalBytes}
                  reached={capacity.videoUploadsBlocked}
                />
              </div>

              <div className="flex flex-col gap-2 border-t pt-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="text-muted-foreground">
                  快照时间：{formatDate(capacity.collectedAt)}
                </span>
                {capacity.stale && (
                  <span className="text-destructive flex items-center gap-2">
                    <AlertTriangle className="size-4 shrink-0" />
                    数据更新时间超过 60 分钟，请刷新后确认
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function ThresholdRow({
  label,
  value,
  total,
  reached,
}: {
  label: string;
  value: number;
  total: number;
  reached: boolean;
}) {
  return (
    <div className="bg-muted/30 flex min-w-0 items-start justify-between gap-3 rounded-md border p-3">
      <div className="min-w-0">
        <p className="font-medium break-words">{label}</p>
        <p className="text-muted-foreground mt-1 break-words">
          {formatBytes(value)} · 当前 {ratio(total, value).toFixed(1)}%
        </p>
      </div>
      <Badge variant={reached ? 'destructive' : 'outline'}>
        {reached ? '已达到' : '未达到'}
      </Badge>
    </div>
  );
}

export const Route = createFileRoute('/admin/storage')({
  component: StoragePage,
});
