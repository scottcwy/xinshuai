import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  RotateCw,
  Video,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { markdownStyles } from '@/components/markdown-content';
import {
  MediaPreviewDialog,
  type MediaPreviewItem,
} from '@/components/media/media-preview-dialog';

import type { AssignmentEditorMediaContext } from './assignment-editor';

type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: DocNode[];
  text?: string;
};

function MarkText({ node }: { node: DocNode }) {
  let children: React.ReactNode = node.text;
  for (const mark of node.marks || []) {
    if (mark.type === 'bold') children = <strong>{children}</strong>;
    else if (mark.type === 'italic') children = <em>{children}</em>;
    else if (mark.type === 'strike') children = <s>{children}</s>;
    else if (mark.type === 'code') children = <code>{children}</code>;
    else if (mark.type === 'link') {
      children = (
        <a
          href={String(mark.attrs?.href || '#')}
          target="_blank"
          rel="noopener noreferrer"
        >
          {children}
        </a>
      );
    }
  }
  return <>{children}</>;
}

function AssetBlock({
  node,
  media,
  onOpenPreview,
}: {
  node: DocNode;
  media?: AssignmentEditorMediaContext | null;
  onOpenPreview?: (preview: MediaPreviewItem) => void;
}) {
  const assetId = String(node.attrs?.assetId || '');
  const caption = String(node.attrs?.caption || node.attrs?.alt || '');
  const [state, setState] = useState<{
    status: 'idle' | 'loading' | 'ready' | 'error';
    url?: string;
  }>({ status: 'idle' });

  const load = useCallback(() => {
    if (!media || !assetId) {
      setState({ status: 'error' });
      return;
    }
    setState({ status: 'loading' });
    media
      .getMediaUrl(assetId, 'inline')
      .then((url) => setState({ status: 'ready', url }))
      .catch(() => setState({ status: 'error' }));
  }, [media, assetId]);

  useEffect(() => {
    if (node.type === 'assetImage' || node.type === 'assetVideo') load();
  }, [node.type, load]);

  const download = () => {
    if (!media || !assetId) return;
    media.getMediaUrl(assetId, 'download').then((url) => {
      window.open(url, '_blank', 'noopener');
    });
  };

  if (node.type === 'assetImage') {
    if (!media) {
      return (
        <div className="border-border bg-muted/40 text-muted-foreground my-2 flex items-center gap-2 rounded border p-3 text-sm">
          <ImageIcon className="size-4" /> {caption || '图片'}
        </div>
      );
    }
    return (
      <figure className="my-2">
        {state.status === 'ready' && state.url ? (
          <button
            type="button"
            onClick={() =>
              onOpenPreview?.({
                kind: 'image',
                title: caption || '图片',
                inlineUrl: state.url,
                assetId,
              })
            }
            aria-label={`放大${caption || '图片'}`}
            title="点击放大"
            className="focus-visible:ring-ring block w-fit max-w-full cursor-zoom-in rounded border focus-visible:ring-2 focus-visible:outline-none"
          >
            <img
              src={state.url}
              alt={caption || '图片'}
              className="max-h-[480px] max-w-full rounded border"
            />
          </button>
        ) : state.status === 'error' ? (
          <div className="border-border bg-muted/40 text-muted-foreground flex items-center gap-2 rounded border p-3 text-sm">
            <ImageIcon className="size-4" /> 图片加载失败
            <button
              type="button"
              onClick={load}
              className="hover:text-foreground inline-flex items-center gap-1"
            >
              <RotateCw className="size-3" /> 重试
            </button>
            <button
              type="button"
              onClick={download}
              className="hover:text-foreground inline-flex items-center gap-1"
            >
              <Download className="size-3" /> 下载
            </button>
          </div>
        ) : (
          <div className="border-border bg-muted/40 text-muted-foreground flex items-center gap-2 rounded border p-3 text-sm">
            <LoaderCircle className="size-4 animate-spin" /> 图片加载中…
          </div>
        )}
        {caption ? (
          <figcaption className="text-muted-foreground mt-1 text-center text-xs">
            {caption}
          </figcaption>
        ) : null}
      </figure>
    );
  }

  if (node.type === 'assetVideo') {
    if (!media) {
      return (
        <div className="border-border bg-muted/40 text-muted-foreground my-2 flex items-center gap-2 rounded border p-3 text-sm">
          <Video className="size-4" /> {caption || '视频'}
        </div>
      );
    }
    return (
      <figure className="my-2">
        {state.status === 'ready' && state.url ? (
          <>
            <button
              type="button"
              onClick={() =>
                onOpenPreview?.({
                  kind: 'video',
                  title: caption || '视频',
                  inlineUrl: state.url,
                  assetId,
                })
              }
              aria-label={`播放${caption || '视频'}`}
              title="点击播放"
              className="focus-visible:ring-ring block w-full cursor-pointer overflow-hidden rounded border bg-black focus-visible:ring-2 focus-visible:outline-none"
            >
              <video
                muted
                playsInline
                preload="metadata"
                className="max-h-[480px] w-full object-contain"
                onLoadedMetadata={(event) => {
                  event.currentTarget.currentTime = 0;
                }}
              >
                <source src={state.url} />
                若无法预览，请点击后使用播放器或下方下载按钮。
              </video>
            </button>
            <div className="text-muted-foreground mt-1 flex items-center justify-between text-xs">
              <span>{caption || '视频'}</span>
              <button
                type="button"
                onClick={download}
                className="hover:text-foreground inline-flex items-center gap-1"
              >
                <Download className="size-3" /> 下载
              </button>
            </div>
          </>
        ) : state.status === 'error' ? (
          <div className="border-border bg-muted/40 text-muted-foreground flex items-center gap-2 rounded border p-3 text-sm">
            <Video className="size-4" /> 视频加载失败
            <button
              type="button"
              onClick={load}
              className="hover:text-foreground inline-flex items-center gap-1"
            >
              <RotateCw className="size-3" /> 重试
            </button>
            <button
              type="button"
              onClick={download}
              className="hover:text-foreground inline-flex items-center gap-1"
            >
              <Download className="size-3" /> 下载
            </button>
          </div>
        ) : (
          <div className="border-border bg-muted/40 text-muted-foreground flex items-center gap-2 rounded border p-3 text-sm">
            <LoaderCircle className="size-4 animate-spin" /> 视频加载中…
          </div>
        )}
      </figure>
    );
  }

  return (
    <div className="border-border bg-muted/40 my-2 flex items-center gap-2 rounded border p-3 text-sm">
      <FileText className="text-muted-foreground size-4" />
      <span className="min-w-0 flex-1 truncate">
        {String(node.attrs?.label || '附件')}
      </span>
      {media ? (
        <button
          type="button"
          onClick={download}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <Download className="size-3" /> 下载
        </button>
      ) : null}
    </div>
  );
}

export function ReadonlyDoc({
  doc,
  media,
  className,
  allowStrike = true,
}: {
  doc: unknown;
  media?: AssignmentEditorMediaContext | null;
  className?: string;
  allowStrike?: boolean;
}) {
  const [preview, setPreview] = useState<MediaPreviewItem | null>(null);
  const node = doc as DocNode | null;
  if (!node || node.type !== 'doc') {
    return (
      <div className={cn('text-muted-foreground text-sm', className)}>
        暂无内容
      </div>
    );
  }
  return (
    <div className={cn(markdownStyles, 'max-w-none text-sm', className)}>
      {node.content?.map((child, index) => (
        <Block
          key={index}
          node={child}
          media={media}
          allowStrike={allowStrike}
          onOpenPreview={setPreview}
        />
      ))}
      <MediaPreviewDialog
        item={preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
        dialogClassName={
          media?.scope.scope === 'learner' ? 'learner-dialog' : undefined
        }
        onDownload={
          preview?.assetId && media
            ? (item) => {
                if (!item.assetId) return;
                media
                  .getMediaUrl(item.assetId, 'download')
                  .then((url) => window.open(url, '_blank', 'noopener'))
                  .catch(() => {
                    // 下载授权失败保持弹窗可见，不打断预览。
                  });
              }
            : undefined
        }
      />
    </div>
  );
}

function Block({
  node,
  media,
  allowStrike,
  onOpenPreview,
}: {
  node: DocNode;
  media?: AssignmentEditorMediaContext | null;
  allowStrike: boolean;
  onOpenPreview?: (preview: MediaPreviewItem) => void;
}) {
  switch (node.type) {
    case 'paragraph':
      return (
        <p>
          {node.content?.map((child, i) => (
            <Inline key={i} node={child} />
          ))}
        </p>
      );
    case 'heading':
      return <Heading node={node} />;
    case 'bulletList':
      return (
        <ul>
          {node.content?.map((child, i) => (
            <li key={i}>
              <Block
                node={child}
                media={media}
                allowStrike={allowStrike}
                onOpenPreview={onOpenPreview}
              />
            </li>
          ))}
        </ul>
      );
    case 'orderedList':
      return (
        <ol start={Number(node.attrs?.start || 1)}>
          {node.content?.map((child, i) => (
            <li key={i}>
              <Block
                node={child}
                media={media}
                allowStrike={allowStrike}
                onOpenPreview={onOpenPreview}
              />
            </li>
          ))}
        </ol>
      );
    case 'blockquote':
      return (
        <blockquote>
          {node.content?.map((child, i) => (
            <Block
              key={i}
              node={child}
              media={media}
              allowStrike={allowStrike}
              onOpenPreview={onOpenPreview}
            />
          ))}
        </blockquote>
      );
    case 'codeBlock':
      return (
        <pre>
          <code>
            {node.content?.map((child, i) => (
              <Inline key={i} node={child} />
            ))}
          </code>
        </pre>
      );
    case 'table':
      return (
        <div className="overflow-x-auto">
          <table>
            <tbody>
              {node.content?.map((row, i) => (
                <tr key={i}>
                  {row.content?.map((cell, j) =>
                    cell.type === 'tableHeader' ? (
                      <th key={j}>
                        {cell.content?.map((child, k) => (
                          <Block
                            key={k}
                            node={child}
                            media={media}
                            allowStrike={allowStrike}
                            onOpenPreview={onOpenPreview}
                          />
                        ))}
                      </th>
                    ) : (
                      <td key={j}>
                        {cell.content?.map((child, k) => (
                          <Block
                            key={k}
                            node={child}
                            media={media}
                            allowStrike={allowStrike}
                            onOpenPreview={onOpenPreview}
                          />
                        ))}
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'assetImageRow':
      return (
        <div className="asset-image-row" data-asset-row="image">
          {node.content?.map((child, i) => (
            <Block
              key={i}
              node={child}
              media={media}
              allowStrike={allowStrike}
              onOpenPreview={onOpenPreview}
            />
          ))}
        </div>
      );
    case 'assetImage':
    case 'assetVideo':
    case 'assetFile':
      return (
        <AssetBlock node={node} media={media} onOpenPreview={onOpenPreview} />
      );
    default:
      return null;
  }
}

function Heading({ node }: { node: DocNode }) {
  const level = Math.min(6, Math.max(1, Number(node.attrs?.level || 2))) as
    | 1
    | 2
    | 3
    | 4
    | 5
    | 6;
  const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  return (
    <Tag>
      {node.content?.map((child, i) => (
        <Inline key={i} node={child} />
      ))}
    </Tag>
  );
}

function Inline({ node }: { node: DocNode }) {
  if (node.type === 'text') return <MarkText node={node} />;
  if (node.type === 'hardBreak') return <br />;
  if (
    node.type === 'assetImage' ||
    node.type === 'assetVideo' ||
    node.type === 'assetFile'
  ) {
    return <AssetBlock node={node} media={null} />;
  }
  return null;
}
