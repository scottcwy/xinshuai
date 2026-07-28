import type { UseQueryResult } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';

import { AdminErrorState } from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

import {
  formatMediaBytes,
  formatMediaDate,
  type AdminMediaAsset,
} from './-media-types';

export function MediaDetailDialog({
  open,
  onOpenChange,
  detailQuery,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detailQuery: UseQueryResult<AdminMediaAsset>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>媒体素材详情</DialogTitle>
          <DialogDescription>
            查看素材处理状态、文件信息和使用情况。
          </DialogDescription>
        </DialogHeader>
        {detailQuery.isPending && (
          <div
            className="space-y-3"
            role="status"
            aria-busy="true"
            aria-label="正在加载媒体资产详情"
          >
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {detailQuery.isError && (
          <AdminErrorState
            error={detailQuery.error}
            onRetry={() => detailQuery.refetch()}
            retrying={detailQuery.isFetching}
            title="媒体素材详情暂时无法打开"
            compact
          />
        )}
        {detailQuery.isSuccess && detailQuery.data && (
          <div className="space-y-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-base font-medium break-words">
                {detailQuery.data.title || '未命名资产'}
              </p>
              <Badge
                variant={
                  detailQuery.data.status === 'ready'
                    ? 'default'
                    : detailQuery.data.status === 'failed'
                      ? 'destructive'
                      : 'secondary'
                }
              >
                {detailQuery.data.status === 'processing'
                  ? '处理中'
                  : detailQuery.data.status === 'ready'
                    ? '就绪'
                    : '失败'}
              </Badge>
            </div>
            <dl className="bg-muted/20 grid min-w-0 gap-3 rounded-lg border p-4 text-sm sm:grid-cols-[112px_1fr]">
              <dt className="text-muted-foreground">素材标识</dt>
              <dd className="text-muted-foreground min-w-0 font-mono text-xs break-all">
                {detailQuery.data.id || '—'}
              </dd>
              <dt className="text-muted-foreground">文件</dt>
              <dd className="min-w-0 break-words">
                {detailQuery.data.originalName || '—'}
              </dd>
              <dt className="text-muted-foreground">类型</dt>
              <dd>{detailQuery.data.kind === 'video' ? '视频' : '图片'}</dd>
              <dt className="text-muted-foreground">大小</dt>
              <dd>{formatMediaBytes(detailQuery.data.sizeBytes)}</dd>
              <dt className="text-muted-foreground">时长</dt>
              <dd>
                {detailQuery.data.durationSeconds === null
                  ? '—'
                  : `${detailQuery.data.durationSeconds} 秒`}
              </dd>
              <dt className="text-muted-foreground">创建人标识</dt>
              <dd className="text-muted-foreground min-w-0 font-mono text-xs break-all">
                {detailQuery.data.createdBy || '—'}
              </dd>
              <dt className="text-muted-foreground">创建时间</dt>
              <dd>{formatMediaDate(detailQuery.data.createdAt)}</dd>
              <dt className="text-muted-foreground">更新时间</dt>
              <dd>{formatMediaDate(detailQuery.data.updatedAt)}</dd>
            </dl>
            {detailQuery.data.errorCode && (
              <div className="border-destructive/30 bg-destructive/5 rounded-lg border p-3 text-sm">
                <p className="text-destructive font-medium">处理未完成</p>
                <p className="text-muted-foreground mt-1 break-words">
                  请重新上传素材，或稍后再试。
                </p>
              </div>
            )}
            {detailQuery.data.publicUrl && (
              <a
                className="text-primary inline-flex min-w-0 items-center gap-2 text-sm underline"
                href={detailQuery.data.publicUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="size-4 shrink-0" />
                <span className="min-w-0 break-all">打开公开资源地址</span>
              </a>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
