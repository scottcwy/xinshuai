import { useCallback, useState } from 'react';
import type { AnyFieldApi } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  X,
} from 'lucide-react';

import { apiGet, pageQuery, type PageResult } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import {
  AdminEmptyState,
  AdminErrorState,
} from '@/components/admin/admin-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';

import { formatMediaBytes, normalizeAdminMediaAsset } from './-media-types';

export interface MediaAssetPickerProps {
  value: string | null;
  onChange: (assetId: string | null) => void;
  kind?: 'image' | 'video';
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

const PAGE_SIZE = 20;

function fieldError(field: AnyFieldApi): string | null {
  if (!field.state.meta.isTouched) return null;
  const first = field.state.meta.errors?.[0] as unknown;
  if (!first) return null;
  if (typeof first === 'string') return first;
  if (first && typeof first === 'object' && 'message' in first) {
    return String((first as { message: unknown }).message);
  }
  return String(first);
}

export function MediaAssetPicker({
  value,
  onChange,
  kind = 'video',
  disabled = false,
  id,
  ariaLabel,
}: MediaAssetPickerProps) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['admin-media-assets-picker', kind, page],
    queryFn: async () => {
      const base = pageQuery('/api/admin/media-assets', {
        page,
        pageSize: PAGE_SIZE,
      });
      const params = new URLSearchParams(base.slice(base.indexOf('?') + 1));
      params.set('kind', kind);
      params.set('status', 'ready');
      const result = await apiGet<PageResult<unknown>>(
        `/api/admin/media-assets?${params}`
      );
      return {
        ...result,
        items: result.items
          .map(normalizeAdminMediaAsset)
          .filter((asset) => asset.kind === kind && asset.status === 'ready'),
      };
    },
    enabled: open,
    retry: false,
  });

  const selectedAssetQuery = useQuery({
    queryKey: ['admin-media-asset-picker-selected', kind, value],
    queryFn: async () =>
      normalizeAdminMediaAsset(
        await apiGet<unknown>(
          `/api/admin/media-assets/${encodeURIComponent(value!)}`
        )
      ),
    enabled: open && Boolean(value),
    retry: false,
  });

  const selectedAsset =
    query.data?.items.find((asset) => asset.id === value) ??
    (selectedAssetQuery.data?.id === value &&
    selectedAssetQuery.data.kind === kind &&
    selectedAssetQuery.data.status === 'ready'
      ? selectedAssetQuery.data
      : undefined);
  const totalPages = Math.max(
    1,
    Math.ceil((query.data?.total ?? 0) / PAGE_SIZE)
  );

  const selectAsset = useCallback(
    (assetId: string) => {
      onChange(assetId);
      setOpen(false);
    },
    [onChange]
  );

  function openPicker() {
    setPage(1);
    setOpen(true);
  }

  const isVideo = kind === 'video';
  const AssetIcon = isVideo ? Film : ImageIcon;
  const assetLabel = isVideo ? '视频' : '图片';

  return (
    <div className="flex min-w-0 items-center gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={openPicker}
        id={id}
        aria-haspopup="dialog"
        aria-label={ariaLabel ?? `选择已就绪${assetLabel}资产`}
        className="min-w-0 flex-1 justify-start gap-2 text-left font-normal"
      >
        <AssetIcon className="text-muted-foreground size-4 shrink-0" />
        <span className="min-w-0 truncate">
          {selectedAsset?.title ||
            selectedAsset?.originalName ||
            (value ? `已选择${assetLabel}` : `选择已就绪${assetLabel}`)}
        </span>
      </Button>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          onClick={() => onChange(null)}
          aria-label={`清除已选${assetLabel}资产`}
          title={`清除已选${assetLabel}资产`}
          className="shrink-0"
        >
          <X className="size-4" />
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>选择{assetLabel}资产</DialogTitle>
            <DialogDescription>
              只显示符合类型且已处理完成的媒体资产。
            </DialogDescription>
          </DialogHeader>

          <div
            className="min-h-0 flex-1 overflow-y-auto"
            role="listbox"
            aria-label={`可选${assetLabel}资产`}
          >
            {query.isPending && (
              <div className="space-y-2" role="status" aria-busy="true">
                {Array.from({ length: 5 }, (_, index) => (
                  <Skeleton key={index} className="h-14 w-full" />
                ))}
                <span className="sr-only">正在加载{assetLabel}资产</span>
              </div>
            )}
            {query.isError && (
              <AdminErrorState
                error={query.error}
                onRetry={() => query.refetch()}
                retrying={query.isFetching}
                title={`${assetLabel}资产加载失败`}
              />
            )}
            {query.isSuccess && query.data.items.length === 0 && (
              <AdminEmptyState
                title={`暂无已就绪${assetLabel}`}
                description={`请先在媒体资产页面上传并等待${assetLabel}处理完成。`}
              />
            )}
            {query.isSuccess && query.data.items.length > 0 && (
              <div className="space-y-1">
                {query.data.items.map((asset) => {
                  const selected = asset.id === value;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => selectAsset(asset.id)}
                      className={cn(
                        'flex w-full min-w-0 items-center gap-3 rounded-md border px-3 py-3 text-left text-sm',
                        'hover:bg-muted focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
                        selected && 'border-primary bg-primary/5'
                      )}
                    >
                      <AssetIcon className="text-muted-foreground size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {asset.title || asset.originalName || '未命名媒体'}
                        </span>
                        <span className="text-muted-foreground mt-1 block text-xs break-all">
                          {asset.originalName ? `${asset.originalName} · ` : ''}
                          {formatMediaBytes(asset.sizeBytes)}
                          {asset.durationSeconds != null
                            ? ` · ${asset.durationSeconds}s`
                            : ''}
                        </span>
                      </span>
                      {selected && (
                        <Check className="text-primary size-4 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {query.isSuccess && query.data.total > PAGE_SIZE && (
            <DialogFooter className="flex-row items-center justify-between sm:justify-between">
              <span className="text-muted-foreground text-xs">
                第 {page} / {totalPages} 页，共 {query.data.total} 个
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1 || query.isFetching}
                  aria-label={`上一页${assetLabel}资产`}
                  title={`上一页${assetLabel}资产`}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() =>
                    setPage((current) => Math.min(totalPages, current + 1))
                  }
                  disabled={page >= totalPages || query.isFetching}
                  aria-label={`下一页${assetLabel}资产`}
                  title={`下一页${assetLabel}资产`}
                >
                  <ChevronRight />
                </Button>
              </div>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function MediaAssetField({
  field,
  label,
  kind,
  disabled,
  ariaLabel,
}: {
  field: AnyFieldApi;
  label: string;
  kind: 'image' | 'video';
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const error = fieldError(field);

  return (
    <Field>
      <FieldLabel htmlFor={field.name}>{label}</FieldLabel>
      <MediaAssetPicker
        value={(field.state.value as string) || null}
        onChange={(assetId) => field.handleChange(assetId ?? '')}
        kind={kind}
        disabled={disabled}
        id={field.name}
        ariaLabel={ariaLabel}
      />
      {error && <p className="text-destructive text-sm">{error}</p>}
    </Field>
  );
}

export function MediaAssetControl({
  id,
  label,
  value,
  onChange,
  kind,
  disabled,
  ariaLabel,
}: {
  id: string;
  label: string;
  value: string | null;
  onChange: (assetId: string | null) => void;
  kind: 'image' | 'video';
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <MediaAssetPicker
        id={id}
        value={value}
        onChange={onChange}
        kind={kind}
        disabled={disabled}
        ariaLabel={ariaLabel}
      />
    </Field>
  );
}
