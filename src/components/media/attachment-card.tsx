'use client';

import { useState } from 'react';
import {
  Download,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Play,
  RotateCw,
  Video,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import {
  isAttachmentAccessExpired,
  useAttachmentAccess,
  type AttachmentAccessPayload,
} from './attachment-access';
import {
  MediaPreviewDialog,
  type MediaPreviewItem,
} from './media-preview-dialog';

export type AttachmentCardMeta = {
  id: string;
  /** assignmentVersionAttachment.type（image|video|attachment）；渲染以 asset.kind 为准。 */
  type: string;
  title: string | null;
  assetKind?: string | null;
  assetMimeType?: string | null;
  assetOriginalName?: string | null;
};

function resolveKind(meta: AttachmentCardMeta, data?: AttachmentAccessPayload) {
  if (data?.kind) return data.kind;
  if (
    meta.assetKind === 'image' ||
    meta.assetKind === 'video' ||
    meta.assetKind === 'attachment'
  ) {
    return meta.assetKind;
  }
  if (
    meta.type === 'image' ||
    meta.type === 'video' ||
    meta.type === 'attachment'
  ) {
    return meta.type;
  }
  return 'attachment';
}

/**
 * 作业案例附件卡片（学员端/管理端复用，模式无关）：
 * 图片显示缩略图、视频显示首帧缩略图（preload="metadata" + muted + playsInline，仅拉元数据
 * 不拉全片）、PDF/其他显示图标+文件名；点击打开 MediaPreviewDialog。
 * 批量缓存（['assignment-media-access', assignmentId]）命中直接渲染；
 * miss 走单附件 access；失败降级「重试/下载」，不白屏。
 */
export function AttachmentCard({
  attachment,
  mode,
  assignmentId,
  courseId,
}: {
  attachment: AttachmentCardMeta;
  mode: 'learner' | 'admin';
  assignmentId: string;
  courseId?: string;
}) {
  const [previewItem, setPreviewItem] = useState<MediaPreviewItem | null>(null);
  const [videoThumbFailed, setVideoThumbFailed] = useState(false);
  const [imageThumbFailed, setImageThumbFailed] = useState(false);

  const initialKind = resolveKind(attachment);
  const accessQuery = useAttachmentAccess({
    assignmentId,
    attachmentId: attachment.id,
    mode,
    courseId,
    // 附件类型无需首帧/缩略图，点击时再取凭证。
    enabled: initialKind !== 'attachment',
  });
  const data = accessQuery.data;
  const kind = resolveKind(attachment, data);

  async function ensureAccess() {
    // 凭证过期（含安全余量）必须重新签发，不能复用已失效签名 URL。
    if (data && !isAttachmentAccessExpired(data.expiresAt)) return data;
    const result = await accessQuery.refetch();
    return result.data;
  }

  async function openPreview() {
    const result = await ensureAccess();
    if (!result) return;
    setPreviewItem({
      kind: result.kind,
      title:
        attachment.title ||
        attachment.assetOriginalName ||
        (result.mimeType ? `${result.mimeType} 附件` : '附件'),
      inlineUrl: result.inlineUrl,
      downloadUrl: result.downloadUrl,
      mimeType: result.mimeType,
    });
  }

  async function download() {
    const result = await ensureAccess();
    // 用 location.assign 而非异步后的 window.open：带 attachment 头会直接触发
    // 下载不离开页面，且不会被弹窗拦截。
    if (result?.downloadUrl) {
      window.location.assign(result.downloadUrl);
    }
  }

  const label =
    attachment.title ||
    attachment.assetOriginalName ||
    (kind === 'image' ? '图片附件' : kind === 'video' ? '视频附件' : '附件');
  const mimeType = data?.mimeType ?? attachment.assetMimeType ?? null;
  const showThumb =
    !accessQuery.isError &&
    (kind === 'image'
      ? !imageThumbFailed
      : kind === 'video' && !videoThumbFailed);

  return (
    <>
      <div className="border-border bg-card flex w-44 flex-col overflow-hidden rounded border">
        <button
          type="button"
          onClick={openPreview}
          disabled={accessQuery.isFetching && !data}
          aria-label={`预览${label}`}
          className={cn(
            'group relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-black/5',
            showThumb ? 'cursor-zoom-in' : 'bg-muted/30',
            'focus-visible:ring-ring hover:bg-black/10 focus-visible:ring-2 focus-visible:outline-none'
          )}
        >
          {accessQuery.isPending ? (
            <LoaderCircle className="text-muted-foreground size-5 animate-spin" />
          ) : showThumb && data?.inlineUrl ? (
            kind === 'image' ? (
              <img
                src={data.inlineUrl}
                alt={label}
                className="size-full object-cover transition-transform group-hover:scale-[1.03]"
                onError={() => setImageThumbFailed(true)}
              />
            ) : (
              <>
                <video
                  src={data.inlineUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="size-full object-cover"
                  onLoadedMetadata={(event) => {
                    event.currentTarget.currentTime = 0;
                  }}
                  onError={() => setVideoThumbFailed(true)}
                />
                <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
                  <Play className="size-8 fill-current" />
                </span>
              </>
            )
          ) : (
            <span className="text-muted-foreground">
              {kind === 'image' ? (
                <ImageIcon className="size-8" />
              ) : kind === 'video' ? (
                <Video className="size-8" />
              ) : (
                <FileText className="size-8" />
              )}
            </span>
          )}
        </button>
        <div className="flex min-w-0 items-center gap-1 px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate text-xs" title={label}>
            {label}
          </span>
          {accessQuery.isError ? (
            <span className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => accessQuery.refetch()}
                title="点击重试"
                aria-label="点击重试"
                className="text-muted-foreground hover:text-foreground inline-flex items-center"
              >
                <RotateCw className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={download}
                title="下载"
                aria-label="下载"
                className="text-muted-foreground hover:text-foreground inline-flex items-center"
              >
                <Download className="size-3.5" />
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={download}
              title="下载"
              aria-label={`下载${label}`}
              className="text-muted-foreground hover:text-foreground inline-flex items-center"
            >
              <Download className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      <MediaPreviewDialog
        item={previewItem}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
        dialogClassName={mode === 'learner' ? 'learner-dialog' : undefined}
      />
    </>
  );
}
