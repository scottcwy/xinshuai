'use client';

import { useEffect, useState } from 'react';
import { Download, FileText, Image as ImageIcon } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type MediaPreviewItem = {
  kind: 'image' | 'video' | 'attachment';
  title: string | null;
  inlineUrl?: string;
  downloadUrl?: string;
  mimeType?: string | null;
  /** 正文媒体场景：下载 URL 可懒取时由宿主通过 onDownload 提供。 */
  assetId?: string;
};

function previewLabel(item: MediaPreviewItem) {
  if (item.title) return item.title;
  if (item.kind === 'image') return '图片预览';
  if (item.kind === 'video') return '视频播放';
  return '附件预览';
}

/**
 * 统一媒体预览弹窗（作业案例附件 + 正文媒体，学员端/管理端复用）。
 * 复用 ui/dialog（Base UI）：焦点管理、aria、Esc、遮罩关闭、移动端适配由 Dialog 保证。
 * 视频不自动播放（无 autoPlay），preload 仅 metadata；弹窗内保留下载。
 */
export function MediaPreviewDialog({
  item,
  onOpenChange,
  onDownload,
  dialogClassName,
}: {
  item: MediaPreviewItem | null;
  onOpenChange: (open: boolean) => void;
  onDownload?: (item: MediaPreviewItem) => void;
  /** 追加到 DialogContent 的 className（如学员端传入 learner-dialog 启用暗色主题）。 */
  dialogClassName?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const open = Boolean(item);
  const label = item ? previewLabel(item) : '媒体预览';

  // 切换/重新打开媒体时复位图片失败态，避免上次失败误伤本次预览。
  useEffect(() => {
    setImageFailed(false);
  }, [item?.inlineUrl]);

  function handleDownload() {
    if (!item) return;
    if (item.downloadUrl) {
      window.open(item.downloadUrl, '_blank', 'noopener');
      return;
    }
    onDownload?.(item);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
    >
      <DialogContent
        className={cn(
          'max-w-[min(56rem,calc(100%-1.5rem))] p-4 sm:max-w-3xl',
          dialogClassName
        )}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base">{label}</DialogTitle>
          <DialogDescription className="sr-only">媒体预览</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[min(68vh,42rem)] min-h-40 items-center justify-center overflow-auto">
          {item?.kind === 'image' && item.inlineUrl && !imageFailed ? (
            <img
              src={item.inlineUrl}
              alt={label}
              className="max-h-[min(68vh,42rem)] max-w-full rounded object-contain"
              onError={() => setImageFailed(true)}
            />
          ) : item?.kind === 'image' && item.inlineUrl && imageFailed ? (
            <div className="border-border bg-muted/40 flex items-center gap-3 rounded border px-5 py-4 text-sm">
              <ImageIcon className="text-muted-foreground size-8" />
              <div className="min-w-0">
                <p className="font-medium">图片加载失败</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  凭证可能已过期，请关闭后重新打开，或使用下方下载按钮。
                </p>
              </div>
            </div>
          ) : item?.kind === 'video' && item.inlineUrl ? (
            <video
              key={item.inlineUrl}
              controls
              playsInline
              preload="metadata"
              src={item.inlineUrl}
              className="max-h-[min(68vh,42rem)] w-full rounded bg-black object-contain"
            />
          ) : (
            <div className="border-border bg-muted/40 flex items-center gap-3 rounded border px-5 py-4 text-sm">
              <FileText className="text-muted-foreground size-8" />
              <div className="min-w-0">
                <p className="max-w-72 truncate font-medium">{label}</p>
                {item?.mimeType ? (
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {item.mimeType}
                  </p>
                ) : null}
                <p className="text-muted-foreground mt-1 text-xs">
                  该类型暂不支持在线预览，请下载后查看。
                </p>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={handleDownload}>
            <Download data-icon="inline-start" />
            下载
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
