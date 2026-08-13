import { useEffect, useRef, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { CircleX, Info, Pencil, Play, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  uploadAdminVideo,
  type AdminVideoUploadProgress,
  type AdminVideoUploadResult,
} from '@/lib/admin-media-video-upload';
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  type PageResult,
} from '@/lib/api-client';
import { sliceUploadToCos } from '@/lib/cos-client';
import { useAdminWriteFeedback } from '@/hooks/use-admin-write-feedback';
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
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { MediaDetailDialog } from './-media-detail-dialog';
import {
  MediaCancelProcessingDialog,
  MediaDeleteDialog,
  MediaEditDialog,
} from './-media-edit-dialogs';
import { MediaPlaybackDialog } from './-media-playback-dialog';
import {
  formatMediaBytes,
  formatMediaDate,
  normalizeAdminMediaAsset,
  type AdminMediaAsset,
} from './-media-types';
import {
  MediaUploadDialog,
  type MediaUploadInput,
} from './-media-upload-dialog';

const PAGE_SIZE = 10;
type KindFilter = 'all' | 'image' | 'video';
type StatusFilter = 'all' | 'processing' | 'ready' | 'failed';
const titleSchema = z.string().trim().min(1, '标题不能为空').max(200);

function mediaKindFilterLabel(kind: KindFilter) {
  return { all: '全部类型', image: '图片', video: '视频' }[kind];
}

function mediaStatusFilterLabel(status: StatusFilter) {
  return {
    all: '全部状态',
    processing: '处理中',
    ready: '就绪',
    failed: '失败',
  }[status];
}

function parseMediaTitle(value: string) {
  const result = titleSchema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? '标题无效');
  }
  return result.data;
}

type AdminMediaUploadResult = {
  asset?: {
    id?: unknown;
    kind?: unknown;
    status?: unknown;
    mimeType?: unknown;
    errorCode?: unknown;
    errorMessage?: unknown;
  };
};

type AdminMediaUploadMutationResult =
  | AdminMediaUploadResult
  | AdminVideoUploadResult;

function normalizeMediaMime(value: unknown) {
  return typeof value === 'string'
    ? value.split(';', 1)[0].trim().toLowerCase()
    : '';
}

function assertImageUploadAccepted(
  result: AdminMediaUploadResult,
  expectedMimeType: string
) {
  const asset = result.asset;
  const normalizedExpectedMime = normalizeMediaMime(expectedMimeType);
  const normalizedResponseMime = normalizeMediaMime(asset?.mimeType);
  if (
    typeof asset?.id !== 'string' ||
    !asset.id ||
    asset?.kind !== 'image' ||
    asset.status !== 'ready' ||
    !normalizedExpectedMime ||
    normalizedResponseMime !== normalizedExpectedMime
  ) {
    throw new Error('媒体上传未完成，请检查文件类型后重试');
  }
  return result;
}

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `media-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function MediaPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite = permissionsQuery.data?.hasPermission('media.write') ?? false;
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<KindFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<AdminMediaAsset | null>(
    null
  );
  const [editingAsset, setEditingAsset] = useState<AdminMediaAsset | null>(
    null
  );
  const [deletingAsset, setDeletingAsset] = useState<AdminMediaAsset | null>(
    null
  );
  const [cancellingAsset, setCancellingAsset] =
    useState<AdminMediaAsset | null>(null);
  const [playingAsset, setPlayingAsset] = useState<AdminMediaAsset | null>(
    null
  );
  const [title, setTitle] = useState('');
  const [uploadKind, setUploadKind] = useState<'image' | 'video'>('image');
  const [uploadTitle, setUploadTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadCancelRequestedRef = useRef(false);
  const uploadStartLockRef = useRef(false);
  const [uploadProgress, setUploadProgress] =
    useState<AdminVideoUploadProgress | null>(null);
  const {
    writeConflict,
    writeError,
    handleWriteError,
    clearWriteFeedback: clearFeedback,
    reloadAfterWriteConflict: reloadAfterConflict,
    invalidateAfterMutation: invalidate,
    retryWrite,
  } = useAdminWriteFeedback({
    reloadKeys: [
      ['admin-media-assets'],
      ['admin-media-jobs'],
      ['admin-operations-media'],
    ],
    invalidateKeys: [
      ['admin-media-assets'],
      ['admin-media-jobs'],
      ['admin-operations-media'],
    ],
    onReloadAfterConflict: () => {
      uploadMutation.reset();
      editMutation.reset();
      deleteMutation.reset();
      playbackMutation.reset();
      setUploadProgress(null);
    },
  });
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setPage(1), [kind, status]);

  const listQuery = useQuery({
    queryKey: ['admin-media-assets', page, kind, status],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (kind !== 'all') params.set('kind', kind);
      if (status !== 'all') params.set('status', status);
      const result = await apiGet<PageResult<unknown>>(
        `/api/admin/media-assets?${params}`
      );
      return { ...result, items: result.items.map(normalizeAdminMediaAsset) };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const detailQuery = useQuery({
    queryKey: ['admin-media-asset', selectedAsset?.id],
    queryFn: async () =>
      normalizeAdminMediaAsset(
        await apiGet<unknown>(
          `/api/admin/media-assets/${encodeURIComponent(selectedAsset!.id)}`
        )
      ),
    enabled: Boolean(selectedAsset),
    retry: false,
  });

  const uploadMutation = useMutation<
    AdminMediaUploadMutationResult,
    Error,
    MediaUploadInput
  >({
    mutationFn: async (input) => {
      const parsedTitle = parseMediaTitle(input.title);
      const controller = new AbortController();
      uploadAbortRef.current = controller;
      uploadCancelRequestedRef.current = false;
      setUploadProgress(
        input.kind === 'video' ? { phase: 'authorizing', percent: 0 } : null
      );

      try {
        if (input.kind === 'image') {
          const body = new FormData();
          body.append('file', input.file);
          body.append('kind', 'image');
          body.append('title', parsedTitle);
          return assertImageUploadAccepted(
            await apiPost<AdminMediaUploadResult>(
              '/api/admin/media-assets',
              body,
              {
                headers: { 'Idempotency-Key': input.idempotencyKey },
                signal: controller.signal,
              }
            ),
            input.file.type
          );
        }

        return await uploadAdminVideo({
          file: input.file,
          title: parsedTitle,
          idempotencyKey: input.idempotencyKey,
          signal: controller.signal,
          onProgress: setUploadProgress,
          dependencies: {
            authorize: (body, signal) =>
              apiPost<unknown>(
                '/api/admin/media-assets/video/authorize',
                body,
                { signal }
              ),
            uploadToCos: ({ authorization, file, onProgress, signal }) =>
              sliceUploadToCos({
                bucket: authorization.bucket,
                region: authorization.region,
                key: authorization.key,
                credentials: authorization.credentials,
                expiresAt: authorization.expiresAt,
                file,
                onProgress,
                signal,
              }),
            confirm: (body, signal) =>
              apiPost<unknown>('/api/admin/media-assets/video/confirm', body, {
                signal,
              }),
            cancel: (body) =>
              apiPost('/api/admin/media-assets/video/cancel', body),
          },
        });
      } finally {
        if (uploadAbortRef.current === controller) {
          uploadAbortRef.current = null;
        }
      }
    },
    onSuccess: (_result, input) => {
      toast.success(
        input.kind === 'video' ? '视频已上传，正在处理' : '媒体上传已提交'
      );
      setCreateOpen(false);
      setSelectedFile(null);
      setUploadTitle('');
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      clearFeedback();
      invalidate();
    },
    onError: (error) => {
      setUploadProgress(null);
      if (uploadCancelRequestedRef.current) {
        clearFeedback();
        return;
      }
      handleWriteError(error);
    },
    onSettled: () => {
      uploadStartLockRef.current = false;
      uploadCancelRequestedRef.current = false;
    },
  });

  const editMutation = useMutation({
    mutationFn: (input: { id: string; title: string }) => {
      const parsedTitle = parseMediaTitle(input.title);
      return apiPatch(
        `/api/admin/media-assets/${encodeURIComponent(input.id)}`,
        {
          title: parsedTitle,
        }
      );
    },
    onSuccess: (_result, input) => {
      toast.success('媒体标题已更新');
      setEditingAsset(null);
      clearFeedback();
      invalidate();
      void queryClient.invalidateQueries({
        queryKey: ['admin-media-asset', input.id],
      });
    },
    onError: handleWriteError,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete(`/api/admin/media-assets/${encodeURIComponent(id)}`),
    onSuccess: (_result, id) => {
      toast.success('媒体资产已删除');
      setDeletingAsset(null);
      setDeleteConfirmText('');
      clearFeedback();
      invalidate();
      void queryClient.invalidateQueries({
        queryKey: ['admin-media-asset', id],
      });
      if (selectedAsset?.id === id) setSelectedAsset(null);
    },
    onError: handleWriteError,
  });

  const cancelProcessingMutation = useMutation({
    mutationFn: (id: string) =>
      apiPost(
        `/api/admin/media-assets/${encodeURIComponent(id)}/cancel-processing`,
        { reason: '管理员取消' }
      ),
    onSuccess: (_result, id) => {
      toast.success('已取消');
      setCancellingAsset(null);
      clearFeedback();
      invalidate();
      void queryClient.invalidateQueries({
        queryKey: ['admin-media-asset', id],
      });
      if (selectedAsset?.id === id) setSelectedAsset(null);
    },
    onError: handleWriteError,
  });

  const playbackMutation = useMutation({
    mutationFn: (id: string) =>
      apiPost<{ manifestUrl: string }>(
        `/api/admin/media-assets/${encodeURIComponent(id)}/playback-token`
      ),
    onSuccess: (result) => {
      clearFeedback();
      setPlaybackUrl(result.manifestUrl);
    },
    onError: handleWriteError,
  });

  function startUpload(input: MediaUploadInput) {
    if (uploadStartLockRef.current || uploadMutation.isPending) return;
    uploadStartLockRef.current = true;
    uploadMutation.mutate(input);
  }

  function retryUpload() {
    const input = uploadMutation.variables;
    if (!input) return;
    startUpload({
      ...input,
      idempotencyKey:
        input.kind === 'video' ? createIdempotencyKey() : input.idempotencyKey,
    });
  }

  function cancelUpload() {
    const controller = uploadAbortRef.current;
    if (!controller) return;
    uploadCancelRequestedRef.current = true;
    controller.abort();
  }

  function retryLastWrite() {
    if (uploadMutation.error && uploadMutation.variables) {
      retryUpload();
      return;
    }
    retryWrite([
      editMutation,
      deleteMutation,
      cancelProcessingMutation,
      playbackMutation,
    ]);
  }

  const columns: Column<AdminMediaAsset>[] = [
    {
      id: 'title',
      header: '素材',
      cell: (asset) => (
        <div className="max-w-[320px] min-w-[180px]">
          {asset.kind === 'image' && asset.publicUrl ? (
            <img
              src={asset.publicUrl}
              alt={asset.title}
              loading="lazy"
              className="h-12 w-12 rounded border object-cover"
            />
          ) : null}
          <p className="font-medium break-words">{asset.title}</p>
          <p className="text-muted-foreground mt-1 text-xs break-all">
            {asset.originalName}
          </p>
        </div>
      ),
    },
    {
      id: 'kind',
      header: '类型',
      cell: (asset) => (
        <Badge variant="outline">
          {asset.kind === 'image' ? '图片' : '视频'}
        </Badge>
      ),
    },
    {
      id: 'status',
      header: '状态',
      cell: (asset) => (
        <div className="space-y-1">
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
                : asset.errorCode === 'MEDIA_JOB_CANCELLED'
                  ? '已取消'
                  : '失败'}
          </Badge>
          {asset.status === 'failed' &&
          asset.errorCode === 'MEDIA_JOB_CANCELLED' ? (
            <p className="text-muted-foreground max-w-[180px] text-xs break-words">
              已取消
            </p>
          ) : (
            asset.errorMessage && (
              <p className="text-destructive max-w-[180px] text-xs break-words">
                处理未完成，请稍后重试。
              </p>
            )
          )}
        </div>
      ),
    },
    {
      id: 'details',
      header: '详情',
      cell: (asset) => (
        <div className="text-muted-foreground min-w-[130px] text-xs">
          <p>
            {formatMediaBytes(asset.sizeBytes)}
            {asset.durationSeconds ? ` · ${asset.durationSeconds}s` : ''}
          </p>
        </div>
      ),
    },
    {
      id: 'createdAt',
      header: '创建时间',
      cell: (asset) => (
        <span className="text-muted-foreground text-xs whitespace-nowrap">
          {formatMediaDate(asset.createdAt)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[150px]',
      cell: (asset) => (
        <div className="flex flex-wrap gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-9"
            onClick={() => {
              clearFeedback();
              setSelectedAsset(asset);
            }}
            aria-label={`查看 ${asset.title} 的详情`}
            title={`查看 ${asset.title} 的详情`}
          >
            <Info className="size-3.5" />
          </Button>
          {canWrite && (
            <Button
              variant="ghost"
              size="icon"
              className="size-9"
              onClick={() => {
                clearFeedback();
                setTitle(asset.title);
                setEditingAsset(asset);
              }}
              aria-label={`编辑 ${asset.title}`}
              title={`编辑 ${asset.title}`}
            >
              <Pencil className="size-3.5" />
            </Button>
          )}
          {asset.kind === 'video' && asset.status === 'ready' && (
            <Button
              variant="ghost"
              size="icon"
              className="size-9"
              onClick={() => {
                clearFeedback();
                setPlaybackUrl(null);
                setPlayingAsset(asset);
              }}
              aria-label={`播放 ${asset.title}`}
              title={`播放 ${asset.title}`}
            >
              <Play className="size-3.5" />
            </Button>
          )}
          {canWrite &&
            asset.kind === 'video' &&
            asset.status === 'processing' && (
              <Button
                variant="ghost"
                size="icon"
                className="size-9"
                onClick={() => {
                  clearFeedback();
                  setCancellingAsset(asset);
                }}
                aria-label={`取消处理 ${asset.title}`}
                title="取消处理"
              >
                <CircleX className="size-3.5" />
              </Button>
            )}
          {canWrite && (
            <Button
              variant="ghost"
              size="icon"
              className="size-9"
              onClick={() => {
                clearFeedback();
                setDeleteConfirmText('');
                setDeletingAsset(asset);
              }}
              aria-label={`删除 ${asset.title}`}
              title={`删除 ${asset.title}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 媒体与运维"
        title="媒体素材"
        description="上传、筛选和维护图片与视频素材；私有素材只提供临时访问。"
        action={
          canWrite ? (
            <MediaUploadDialog
              open={createOpen}
              onOpenChange={(open) => {
                if (open) {
                  clearFeedback();
                  if (
                    !uploadMutation.isPending &&
                    !uploadStartLockRef.current
                  ) {
                    uploadMutation.reset();
                  }
                }
                if (!open) {
                  cancelUpload();
                  setSelectedFile(null);
                  setUploadTitle('');
                  setUploadKind('image');
                  setUploadProgress(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }
                setCreateOpen(open);
              }}
              mutation={uploadMutation}
              onRetry={retryUpload}
              onReload={reloadAfterConflict}
              onStartUpload={startUpload}
              videoProgress={uploadProgress}
              uploadKind={uploadKind}
              setUploadKind={setUploadKind}
              uploadTitle={uploadTitle}
              setUploadTitle={setUploadTitle}
              selectedFile={selectedFile}
              setSelectedFile={setSelectedFile}
              fileInputRef={fileInputRef}
              onClose={() => {
                cancelUpload();
                setCreateOpen(false);
              }}
            />
          ) : undefined
        }
      />
      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="媒体素材" />
      )}
      {writeConflict && (
        <AdminConflictState
          message={writeConflict.message}
          onReload={reloadAfterConflict}
          retrying={listQuery.isFetching}
        />
      )}
      {writeError && (
        <AdminErrorState
          error={writeError}
          onRetry={retryLastWrite}
          retrying={
            uploadMutation.isPending ||
            editMutation.isPending ||
            deleteMutation.isPending
          }
          title="媒体操作未完成，请重试"
        />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Select
          value={kind}
          onValueChange={(value) => setKind(value as KindFilter)}
        >
          <SelectTrigger className="w-full sm:w-36" aria-label="媒体类型筛选">
            <SelectValue>{mediaKindFilterLabel(kind)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部类型</SelectItem>
            <SelectItem value="image">图片</SelectItem>
            <SelectItem value="video">视频</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={status}
          onValueChange={(value) => setStatus(value as StatusFilter)}
        >
          <SelectTrigger className="w-full sm:w-36" aria-label="媒体状态筛选">
            <SelectValue>{mediaStatusFilterLabel(status)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="processing">处理中</SelectItem>
            <SelectItem value="ready">就绪</SelectItem>
            <SelectItem value="failed">失败</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            total={listQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(asset) => asset.id}
            columnPreferenceKey="media-assets"
            tableLabel="媒体素材列表"
            emptyText="暂无媒体素材。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>
      <MediaDetailDialog
        open={Boolean(selectedAsset)}
        onOpenChange={(open) => {
          if (!open) setSelectedAsset(null);
        }}
        detailQuery={detailQuery}
      />
      <MediaEditDialog
        editingAsset={editingAsset}
        onClose={() => setEditingAsset(null)}
        title={title}
        setTitle={setTitle}
        mutation={editMutation}
        onRetry={retryLastWrite}
        onReload={reloadAfterConflict}
      />
      <MediaCancelProcessingDialog
        asset={cancellingAsset}
        pending={cancelProcessingMutation.isPending}
        onConfirm={() =>
          cancellingAsset && cancelProcessingMutation.mutate(cancellingAsset.id)
        }
        onCancel={() => {
          setCancellingAsset(null);
          cancelProcessingMutation.reset();
        }}
        error={cancelProcessingMutation.error}
        onRetry={retryLastWrite}
        onReload={reloadAfterConflict}
      />
      <MediaDeleteDialog
        asset={deletingAsset}
        confirmText={deleteConfirmText}
        onConfirmTextChange={setDeleteConfirmText}
        pending={deleteMutation.isPending}
        onConfirm={() =>
          deletingAsset && deleteMutation.mutate(deletingAsset.id)
        }
        onCancel={() => {
          setDeletingAsset(null);
          setDeleteConfirmText('');
        }}
        error={deleteMutation.error}
        onRetry={retryLastWrite}
        onReload={reloadAfterConflict}
      />
      <MediaPlaybackDialog
        playingAsset={playingAsset}
        playbackUrl={playbackUrl}
        onOpenChange={(open) => {
          if (!open) {
            setPlayingAsset(null);
            setPlaybackUrl(null);
          }
        }}
        mutation={playbackMutation}
        onReload={reloadAfterConflict}
      />
    </div>
  );
}

export const Route = createFileRoute('/admin/media')({ component: MediaPage });
