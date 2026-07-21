import { useEffect, useRef, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  ExternalLink,
  Filter,
  Info,
  Pencil,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  apiDelete,
  ApiError,
  apiGet,
  apiPatch,
  apiPost,
  type PageResult,
} from '@/lib/api-client';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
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
  formatMediaBytes,
  formatMediaDate,
  normalizeAdminMediaAsset,
  type AdminMediaAsset,
} from './-media-types';

const PAGE_SIZE = 10;
type KindFilter = 'all' | 'image' | 'video';
type StatusFilter = 'all' | 'processing' | 'ready' | 'failed';
const titleSchema = z.string().trim().min(1, '标题不能为空').max(200);

function parseMediaTitle(value: string) {
  const result = titleSchema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? '标题无效');
  }
  return result.data;
}

function MediaWriteFeedback({
  error,
  title,
  onRetry,
  onReload,
  retrying,
}: {
  error: unknown;
  title: string;
  onRetry: () => void;
  onReload: () => void;
  retrying: boolean;
}) {
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        compact
        message={error.message}
        onReload={onReload}
        retrying={retrying}
      />
    );
  }

  return (
    <AdminErrorState
      compact
      error={error}
      onRetry={onRetry}
      retrying={retrying}
      title={title}
    />
  );
}

function AdminHlsPlayer({ src, title }: { src: string; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let disposed = false;
    let hls: { destroy: () => void } | null = null;
    const handleNativeError = () =>
      setError('视频加载失败，请重新获取临时播放地址。');

    setError(null);
    video.addEventListener('error', handleNativeError);

    video.dataset.playbackEngine = 'hlsjs-loading';
    void import('hls.js')
      .then(({ default: Hls }) => {
        if (disposed) return;
        if (Hls.isSupported()) {
          video.dataset.playbackEngine = 'hlsjs';
          const player = new Hls();
          hls = player;
          player.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) handleNativeError();
          });
          player.loadSource(src);
          player.attachMedia(video);
          return;
        }

        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.dataset.playbackEngine = 'native';
          video.src = src;
          return;
        }

        video.dataset.playbackEngine = 'unsupported';
        setError('当前浏览器不支持 HLS 视频播放。');
      })
      .catch(() => {
        video.dataset.playbackEngine = 'hlsjs-import-error';
        handleNativeError();
      });

    return () => {
      disposed = true;
      video.removeEventListener('error', handleNativeError);
      hls?.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [src]);

  return (
    <div className="space-y-2">
      <video
        ref={videoRef}
        className="aspect-video w-full rounded-md bg-black"
        controls
        playsInline
        preload="metadata"
        aria-label={`播放 ${title}`}
      />
      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}

function MediaPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite = permissionsQuery.data?.hasPermission('media.write') ?? false;
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<KindFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [draftCreatedBy, setDraftCreatedBy] = useState('');
  const [createdBy, setCreatedBy] = useState('');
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
  const [playingAsset, setPlayingAsset] = useState<AdminMediaAsset | null>(
    null
  );
  const [title, setTitle] = useState('');
  const [uploadKind, setUploadKind] = useState<'image' | 'video'>('image');
  const [uploadTitle, setUploadTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setPage(1), [kind, status, createdBy]);

  const listQuery = useQuery({
    queryKey: ['admin-media-assets', page, kind, status, createdBy],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (kind !== 'all') params.set('kind', kind);
      if (status !== 'all') params.set('status', status);
      if (createdBy) params.set('createdBy', createdBy);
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

  function clearFeedback() {
    setWriteConflict(null);
    setWriteError(null);
  }

  function handleWriteError(error: Error) {
    if (error instanceof ApiError && error.isConflict) {
      setWriteConflict(error);
      setWriteError(null);
    } else setWriteError(error);
  }

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['admin-media-assets'] });
  }

  function reloadAfterConflict() {
    setWriteConflict(null);
    uploadMutation.reset();
    editMutation.reset();
    deleteMutation.reset();
    playbackMutation.reset();
    void queryClient.refetchQueries({ queryKey: ['admin-media-assets'] });
  }

  const uploadMutation = useMutation({
    mutationFn: async (input: {
      file: File;
      kind: 'image' | 'video';
      title: string;
      idempotencyKey: string;
    }) => {
      const parsedTitle = parseMediaTitle(input.title);
      const body = new FormData();
      body.append('file', input.file);
      body.append('kind', input.kind);
      body.append('title', parsedTitle);
      return apiPost('/api/admin/media-assets', body, {
        headers: { 'Idempotency-Key': input.idempotencyKey },
      });
    },
    onSuccess: () => {
      toast.success('媒体上传已提交');
      setCreateOpen(false);
      setSelectedFile(null);
      setUploadTitle('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      clearFeedback();
      invalidate();
    },
    onError: handleWriteError,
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
    onSuccess: () => {
      toast.success('媒体标题已更新');
      setEditingAsset(null);
      clearFeedback();
      invalidate();
    },
    onError: handleWriteError,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete(`/api/admin/media-assets/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success('媒体资产已删除');
      setDeletingAsset(null);
      setDeleteConfirmText('');
      clearFeedback();
      invalidate();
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

  function retryLastWrite() {
    const error = writeError;
    if (uploadMutation.error === error && uploadMutation.variables)
      uploadMutation.mutate(uploadMutation.variables);
    else if (editMutation.error === error && editMutation.variables)
      editMutation.mutate(editMutation.variables);
    else if (deleteMutation.error === error && deleteMutation.variables)
      deleteMutation.mutate(deleteMutation.variables);
    else if (playbackMutation.error === error && playbackMutation.variables)
      playbackMutation.mutate(playbackMutation.variables);
  }

  const columns: Column<AdminMediaAsset>[] = [
    {
      id: 'title',
      header: '资产',
      cell: (asset) => (
        <div className="max-w-[320px] min-w-[180px]">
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
                : '失败'}
          </Badge>
          {asset.errorCode && (
            <p className="text-destructive max-w-[180px] text-xs break-words">
              {asset.errorCode}: {asset.errorMessage}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'details',
      header: '详情',
      cell: (asset) => (
        <div className="text-muted-foreground min-w-[130px] text-xs">
          <p>{asset.mimeType || '—'}</p>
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
        title="媒体资产"
        description="上传、筛选和维护图片/视频资产；私有媒体不显示永久 URL。"
        action={
          canWrite ? (
            <Dialog
              open={createOpen}
              onOpenChange={(open) => {
                if (open) clearFeedback();
                if (!open) {
                  setSelectedFile(null);
                  setUploadTitle('');
                  setUploadKind('image');
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }
                setCreateOpen(open);
              }}
            >
              <DialogTrigger className="bg-primary text-primary-foreground hover:bg-primary/80 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium">
                <Plus className="size-4" />
                上传媒体
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>上传媒体</DialogTitle>
                  <DialogDescription>
                    字段固定为
                    file、kind、title。视频处理完成前不能播放或用于发布。
                  </DialogDescription>
                </DialogHeader>
                {uploadMutation.error && (
                  <MediaWriteFeedback
                    error={uploadMutation.error}
                    title="上传失败"
                    onRetry={retryLastWrite}
                    onReload={reloadAfterConflict}
                    retrying={uploadMutation.isPending}
                  />
                )}
                <div className="space-y-4">
                  <Field>
                    <FieldLabel htmlFor="media-upload-kind">类型</FieldLabel>
                    <Select
                      value={uploadKind}
                      onValueChange={(value) => {
                        setUploadKind(value as 'image' | 'video');
                        setSelectedFile(null);
                        if (fileInputRef.current)
                          fileInputRef.current.value = '';
                      }}
                    >
                      <SelectTrigger id="media-upload-kind" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="image">图片</SelectItem>
                        <SelectItem value="video">视频</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="media-upload-title">标题</FieldLabel>
                    <Input
                      id="media-upload-title"
                      value={uploadTitle}
                      onChange={(event) => setUploadTitle(event.target.value)}
                      disabled={uploadMutation.isPending}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="media-upload-file">文件</FieldLabel>
                    <Input
                      ref={fileInputRef}
                      id="media-upload-file"
                      type="file"
                      accept={uploadKind === 'image' ? 'image/*' : 'video/*'}
                      onChange={(event) =>
                        setSelectedFile(event.target.files?.[0] ?? null)
                      }
                      disabled={uploadMutation.isPending}
                    />
                  </Field>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreateOpen(false)}
                  >
                    取消
                  </Button>
                  <Button
                    disabled={
                      !selectedFile ||
                      !uploadTitle.trim() ||
                      uploadMutation.isPending
                    }
                    onClick={() => {
                      if (selectedFile)
                        uploadMutation.mutate({
                          file: selectedFile,
                          kind: uploadKind,
                          title: uploadTitle.trim(),
                          idempotencyKey: crypto.randomUUID(),
                        });
                    }}
                  >
                    <Upload className="size-4" />
                    {uploadMutation.isPending ? '上传中' : '开始上传'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : undefined
        }
      />
      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="媒体资产" />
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
          title="操作失败"
        />
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setCreatedBy(draftCreatedBy.trim());
        }}
      >
        <Select
          value={kind}
          onValueChange={(value) => setKind(value as KindFilter)}
        >
          <SelectTrigger className="w-full sm:w-36" aria-label="媒体类型筛选">
            <SelectValue />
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
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="processing">处理中</SelectItem>
            <SelectItem value="ready">就绪</SelectItem>
            <SelectItem value="failed">失败</SelectItem>
          </SelectContent>
        </Select>
        <Input
          id="media-created-by"
          value={draftCreatedBy}
          onChange={(event) => setDraftCreatedBy(event.target.value)}
          placeholder="按创建者 ID 筛选"
          aria-label="按创建者 ID 筛选"
          className="w-full sm:w-56"
        />
        <Button type="submit" variant="outline">
          <Filter className="size-4" />
          应用筛选
        </Button>
      </form>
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
            tableLabel="媒体资产列表"
            emptyText="暂无媒体资产。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>
      <Dialog
        open={Boolean(selectedAsset)}
        onOpenChange={(open) => {
          if (!open) setSelectedAsset(null);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>媒体资产详情</DialogTitle>
            <DialogDescription>
              读取单资产管理接口返回的处理状态和文件元数据；引用对象由后端另行提供时再展示。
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
              title="媒体资产详情加载失败"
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
                <dt className="text-muted-foreground">资产 ID</dt>
                <dd className="min-w-0 font-mono text-xs break-all">
                  {detailQuery.data.id || '—'}
                </dd>
                <dt className="text-muted-foreground">文件</dt>
                <dd className="min-w-0 break-words">
                  {detailQuery.data.originalName || '—'}
                </dd>
                <dt className="text-muted-foreground">类型</dt>
                <dd>{detailQuery.data.kind === 'video' ? '视频' : '图片'}</dd>
                <dt className="text-muted-foreground">MIME</dt>
                <dd className="min-w-0 break-all">
                  {detailQuery.data.mimeType || '—'}
                </dd>
                <dt className="text-muted-foreground">大小</dt>
                <dd>{formatMediaBytes(detailQuery.data.sizeBytes)}</dd>
                <dt className="text-muted-foreground">时长</dt>
                <dd>
                  {detailQuery.data.durationSeconds === null
                    ? '—'
                    : `${detailQuery.data.durationSeconds} 秒`}
                </dd>
                <dt className="text-muted-foreground">创建者</dt>
                <dd className="min-w-0 font-mono text-xs break-all">
                  {detailQuery.data.createdBy || '—'}
                </dd>
                <dt className="text-muted-foreground">创建时间</dt>
                <dd>{formatMediaDate(detailQuery.data.createdAt)}</dd>
                <dt className="text-muted-foreground">更新时间</dt>
                <dd>{formatMediaDate(detailQuery.data.updatedAt)}</dd>
              </dl>
              {detailQuery.data.errorCode && (
                <div className="border-destructive/30 bg-destructive/5 rounded-lg border p-3 text-sm">
                  <p className="text-destructive font-medium">处理失败信息</p>
                  <p className="text-muted-foreground mt-1 break-words">
                    {detailQuery.data.errorCode}
                    {detailQuery.data.errorMessage
                      ? `：${detailQuery.data.errorMessage}`
                      : ''}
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
      <Dialog
        open={!!editingAsset}
        onOpenChange={(open) => !open && setEditingAsset(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑媒体标题</DialogTitle>
          </DialogHeader>
          {editMutation.error && (
            <MediaWriteFeedback
              error={editMutation.error}
              title="保存失败"
              onRetry={retryLastWrite}
              onReload={reloadAfterConflict}
              retrying={editMutation.isPending}
            />
          )}
          <Field>
            <FieldLabel htmlFor="media-edit-title">标题</FieldLabel>
            <Input
              id="media-edit-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={editMutation.isPending}
            />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingAsset(null)}>
              取消
            </Button>
            <Button
              disabled={!title.trim() || editMutation.isPending}
              onClick={() =>
                editingAsset &&
                editMutation.mutate({
                  id: editingAsset.id,
                  title: title.trim(),
                })
              }
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DeleteDialog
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
      <Dialog
        open={!!playingAsset}
        onOpenChange={(open) => {
          if (!open) {
            setPlayingAsset(null);
            setPlaybackUrl(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>播放授权</DialogTitle>
            <DialogDescription>
              播放地址为临时授权地址，不会保存为永久媒体 URL。
            </DialogDescription>
          </DialogHeader>
          {playbackMutation.error && (
            <MediaWriteFeedback
              error={playbackMutation.error}
              title="获取播放授权失败"
              onRetry={() =>
                playingAsset && playbackMutation.mutate(playingAsset.id)
              }
              onReload={reloadAfterConflict}
              retrying={playbackMutation.isPending}
            />
          )}
          {!playbackUrl && !playbackMutation.error && (
            <Button
              onClick={() =>
                playingAsset && playbackMutation.mutate(playingAsset.id)
              }
              disabled={playbackMutation.isPending}
            >
              <Play className="size-4" />
              {playbackMutation.isPending ? '获取中' : '获取临时播放地址'}
            </Button>
          )}
          {playbackUrl && (
            <div className="space-y-3">
              <AdminHlsPlayer
                src={playbackUrl}
                title={playingAsset?.title || '视频'}
              />
              <a
                className="text-muted-foreground flex items-center gap-2 text-xs break-all underline"
                href={playbackUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="size-4 shrink-0" />
                在外部播放器中打开 HLS 地址
              </a>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DeleteDialog({
  asset,
  confirmText,
  onConfirmTextChange,
  pending,
  onConfirm,
  onCancel,
  error,
  onRetry,
  onReload,
}: {
  asset: AdminMediaAsset | null;
  confirmText: string;
  onConfirmTextChange: (value: string) => void;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  error: Error | null;
  onRetry: () => void;
  onReload: () => void;
}) {
  if (!asset) return null;
  const canConfirm = confirmText === asset.title && !pending;
  return (
    <Dialog open={!!asset} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除媒体资产</DialogTitle>
          <DialogDescription>
            删除会软删除资产；被课程、案例、站点内容或其他业务对象引用，或仍在处理中的资产会被后端拒绝。
          </DialogDescription>
        </DialogHeader>
        {error && (
          <MediaWriteFeedback
            error={error}
            title="删除失败"
            onRetry={onRetry}
            onReload={onReload}
            retrying={pending}
          />
        )}
        <div className="bg-destructive/5 border-destructive/30 flex gap-3 rounded-md border p-3 text-sm">
          <AlertTriangle className="text-destructive size-4 shrink-0" />
          <p className="break-words">
            目标：{asset.title}
            <br />
            后果：资产不再出现在媒体列表中；引用冲突不会被前端绕过。
          </p>
        </div>
        <Field>
          <FieldLabel htmlFor="media-delete-confirm">
            请输入资产标题确认
          </FieldLabel>
          <Input
            id="media-delete-confirm"
            value={confirmText}
            onChange={(event) => onConfirmTextChange(event.target.value)}
            placeholder={asset.title}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            取消
          </Button>
          <Button
            variant="destructive"
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            确认删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const Route = createFileRoute('/admin/media')({ component: MediaPage });
