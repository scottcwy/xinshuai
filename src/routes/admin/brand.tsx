import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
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
  Pencil,
  Plus,
  Trash2,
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
import { TextField } from '@/components/form-field';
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
import { Input } from '@/components/ui/input';

import type { AdminBrand } from './-brand-types';
import { MediaAssetField } from './-media-asset-picker';

const PAGE_SIZE = 10;

const brandSchema = z.object({
  name: z.string().min(1, '名称不能为空').max(200, '名称最多200个字符'),
  logoImageAssetId: z
    .string()
    .max(128, 'Logo 素材标识最多128个字符')
    .optional(),
  websiteUrl: z
    .string()
    .max(2048, '官网链接最多2048个字符')
    .refine((value) => value === '' || /^https:\/\/.+/.test(value), {
      message: '官网链接必须以 https:// 开头',
    })
    .optional(),
  sortOrder: z
    .number()
    .int()
    .min(0, '排序最小为0')
    .max(100000, '排序最大为100000'),
});

type BrandForm = z.infer<typeof brandSchema>;

const emptyForm: BrandForm = {
  name: '',
  logoImageAssetId: '',
  websiteUrl: '',
  sortOrder: 0,
};

type IsActiveFilter = 'all' | 'active' | 'inactive';

function BrandPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('site-content.write') ?? false;
  const [page, setPage] = useState(1);
  const [isActiveFilter, setIsActiveFilter] = useState<IsActiveFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<AdminBrand | null>(null);
  const [deletingBrand, setDeletingBrand] = useState<AdminBrand | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);

  useEffect(() => {
    setPage(1);
  }, [isActiveFilter]);

  const listQuery = useQuery({
    queryKey: ['admin-brands', page, isActiveFilter],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (isActiveFilter === 'active') params.set('isActive', 'true');
      if (isActiveFilter === 'inactive') params.set('isActive', 'false');
      return apiGet<PageResult<AdminBrand>>(`/api/admin/brands?${params}`);
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  function handleWriteError(error: Error) {
    if (error instanceof ApiError && error.isConflict) {
      setWriteConflict(error);
      setWriteError(null);
      return;
    }
    setWriteError(error);
  }

  function clearWriteFeedback() {
    setWriteConflict(null);
    setWriteError(null);
  }

  function reloadAfterWriteConflict() {
    setWriteConflict(null);
    void queryClient.refetchQueries({ queryKey: ['admin-brands'] });
  }

  function invalidateAfterMutation() {
    queryClient.invalidateQueries({ queryKey: ['admin-brands'] });
  }

  const createForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: brandSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync({
        name: value.name.trim(),
        logoImageAssetId: value.logoImageAssetId?.trim() || null,
        websiteUrl: value.websiteUrl?.trim() || null,
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: (body: {
      name: string;
      logoImageAssetId: string | null;
      websiteUrl: string | null;
      sortOrder: number;
    }) => apiPost('/api/admin/brands', body),
    onSuccess: () => {
      toast.success('品牌已创建');
      setCreateOpen(false);
      createForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const editForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: brandSchema },
    onSubmit: async ({ value }) => {
      if (!editingBrand) return;
      await editMutation.mutateAsync({
        id: editingBrand.id,
        name: value.name.trim(),
        logoImageAssetId: value.logoImageAssetId?.trim() || null,
        websiteUrl: value.websiteUrl?.trim() || null,
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  const editMutation = useMutation({
    mutationFn: (body: {
      id: string;
      name: string;
      logoImageAssetId: string | null;
      websiteUrl: string | null;
      sortOrder: number;
    }) =>
      apiPatch(`/api/admin/brands/${encodeURIComponent(body.id)}`, {
        name: body.name,
        logoImageAssetId: body.logoImageAssetId,
        websiteUrl: body.websiteUrl,
        sortOrder: body.sortOrder,
      }),
    onSuccess: () => {
      toast.success('品牌已更新');
      setEditingBrand(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      apiPatch(`/api/admin/brands/${encodeURIComponent(vars.id)}`, {
        isActive: vars.isActive,
      }),
    onSuccess: () => {
      toast.success('状态已更新');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete(`/api/admin/brands/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success('品牌已删除');
      setDeletingBrand(null);
      setDeleteConfirmText('');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  function openEdit(brand: AdminBrand) {
    clearWriteFeedback();
    editForm.reset({
      name: brand.name,
      logoImageAssetId: brand.logoImageAssetId ?? '',
      websiteUrl: brand.websiteUrl ?? '',
      sortOrder: brand.sortOrder,
    });
    setEditingBrand(brand);
  }

  function openDelete(brand: AdminBrand) {
    clearWriteFeedback();
    setDeleteConfirmText('');
    setDeletingBrand(brand);
  }

  function retryLastWrite() {
    const lastError = writeError;
    if (createMutation.error === lastError && createMutation.variables) {
      createMutation.mutate(createMutation.variables);
      return;
    }
    if (editMutation.error === lastError && editMutation.variables) {
      editMutation.mutate(editMutation.variables);
      return;
    }
    if (
      toggleActiveMutation.error === lastError &&
      toggleActiveMutation.variables
    ) {
      toggleActiveMutation.mutate(toggleActiveMutation.variables);
      return;
    }
    if (deleteMutation.error === lastError && deleteMutation.variables) {
      deleteMutation.mutate(deleteMutation.variables);
    }
  }

  const hasOpenWriteDialog =
    createOpen || Boolean(editingBrand || deletingBrand);
  const allMutationsPending =
    createMutation.isPending ||
    editMutation.isPending ||
    toggleActiveMutation.isPending ||
    deleteMutation.isPending;

  const columns: Column<AdminBrand>[] = [
    {
      id: 'name',
      header: '名称',
      cell: (brand) => (
        <div className="max-w-[320px] min-w-[140px]">
          <span className="font-medium">{brand.name}</span>
          {brand.websiteUrl && (
            <a
              href={brand.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground mt-1 flex items-center gap-1 truncate text-xs hover:underline"
            >
              <ExternalLink className="size-3 shrink-0" />
              <span className="truncate">{brand.websiteUrl}</span>
            </a>
          )}
        </div>
      ),
    },
    {
      id: 'logoImageAssetId',
      header: '素材标识',
      cell: (brand) =>
        brand.logoImageAssetId ? (
          <span className="text-muted-foreground font-mono text-xs">
            {brand.logoImageAssetId}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: 'sortOrder',
      header: '排序',
      cell: (brand) => brand.sortOrder,
    },
    {
      id: 'isActive',
      header: '状态',
      cell: (brand) => (
        <Badge variant={brand.isActive ? 'default' : 'secondary'}>
          {brand.isActive ? '已激活' : '未激活'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[100px]',
      cell: (brand) =>
        canWrite ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openEdit(brand)}
              aria-label={`编辑 ${brand.name}`}
              title={`编辑 ${brand.name}`}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openDelete(brand)}
              aria-label={`删除 ${brand.name}`}
              title={`删除 ${brand.name}`}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">仅可查看</span>
        ),
    },
  ];

  function renderBrandFields(form: typeof createForm) {
    return (
      <div className="space-y-4 py-4">
        <form.Field name="name">
          {(field) => (
            <TextField field={field} label="名称" placeholder="如：浮光AIGC" />
          )}
        </form.Field>
        <form.Field name="logoImageAssetId">
          {(field) => (
            <MediaAssetField field={field} label="Logo 图片" kind="image" />
          )}
        </form.Field>
        <form.Field name="websiteUrl">
          {(field) => (
            <TextField
              field={field}
              label="官网链接"
              placeholder="https://..."
              autoComplete="url"
            />
          )}
        </form.Field>
        <form.Field name="sortOrder">
          {(field) => (
            <TextField
              field={field}
              label="排序"
              type="number"
              placeholder="0"
            />
          )}
        </form.Field>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="品牌信息"
        description="维护官网展示的品牌名称、Logo 图片、官网链接、排序和显隐。"
        action={
          canWrite ? (
            <Dialog
              open={createOpen}
              onOpenChange={(open) => {
                if (open) clearWriteFeedback();
                setCreateOpen(open);
              }}
            >
              <DialogTrigger className="bg-primary text-primary-foreground hover:bg-primary/80 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors">
                <Plus className="size-4" />
                新建品牌
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>新建品牌</DialogTitle>
                  <DialogDescription>
                    创建后默认为未激活状态，需要手动激活才能在官网展示。
                  </DialogDescription>
                </DialogHeader>
                {createMutation.error === writeConflict && writeConflict && (
                  <AdminConflictState
                    message={writeConflict.message}
                    onReload={reloadAfterWriteConflict}
                    retrying={listQuery.isFetching}
                    compact
                  />
                )}
                {createMutation.error === writeError && writeError && (
                  <AdminErrorState
                    error={writeError}
                    onRetry={retryLastWrite}
                    retrying={createMutation.isPending}
                    title="操作失败"
                    compact
                  />
                )}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void createForm.handleSubmit();
                  }}
                >
                  {renderBrandFields(createForm)}
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                    >
                      取消
                    </Button>
                    <Button type="submit" disabled={createMutation.isPending}>
                      保存
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : undefined
        }
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="品牌信息" />
      )}

      {writeConflict && !hasOpenWriteDialog && (
        <AdminConflictState
          message={writeConflict.message}
          onReload={reloadAfterWriteConflict}
          retrying={listQuery.isFetching}
        />
      )}
      {writeError && !hasOpenWriteDialog && (
        <AdminErrorState
          error={writeError}
          onRetry={retryLastWrite}
          retrying={allMutationsPending}
          title="操作失败"
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'active', 'inactive'] as const).map((value) => (
          <Button
            key={value}
            variant={isActiveFilter === value ? 'default' : 'outline'}
            size="sm"
            onClick={() => setIsActiveFilter(value)}
          >
            {value === 'all'
              ? '全部'
              : value === 'active'
                ? '已激活'
                : '未激活'}
          </Button>
        ))}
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
            rowKey={(brand) => brand.id}
            columnPreferenceKey="brands"
            tableLabel="品牌列表"
            emptyText="暂无品牌信息。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={!!editingBrand}
        onOpenChange={(open) => !open && setEditingBrand(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑品牌</DialogTitle>
            <DialogDescription>
              修改品牌名称、Logo 图片、官网链接或排序。
            </DialogDescription>
          </DialogHeader>
          {editMutation.error === writeConflict && writeConflict && (
            <AdminConflictState
              message={writeConflict.message}
              onReload={reloadAfterWriteConflict}
              retrying={listQuery.isFetching}
              compact
            />
          )}
          {editMutation.error === writeError && writeError && (
            <AdminErrorState
              error={writeError}
              onRetry={retryLastWrite}
              retrying={editMutation.isPending}
              title="操作失败"
              compact
            />
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void editForm.handleSubmit();
            }}
          >
            {renderBrandFields(editForm)}
            {editingBrand && (
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div>
                  <p className="text-sm font-medium">激活状态</p>
                  <p className="text-muted-foreground text-xs">
                    {editingBrand.isActive ? '当前在官网展示中' : '当前不可见'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    toggleActiveMutation.mutate({
                      id: editingBrand.id,
                      isActive: !editingBrand.isActive,
                    })
                  }
                  disabled={toggleActiveMutation.isPending}
                  aria-label={editingBrand.isActive ? '设为未激活' : '设为激活'}
                  title={editingBrand.isActive ? '设为未激活' : '设为激活'}
                >
                  {editingBrand.isActive ? '停用' : '激活'}
                </Button>
              </div>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingBrand(null)}
              >
                取消
              </Button>
              <Button type="submit" disabled={editMutation.isPending}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DeleteConfirmationDialog
        brand={deletingBrand}
        confirmText={deleteConfirmText}
        onConfirmTextChange={setDeleteConfirmText}
        pending={deleteMutation.isPending}
        writeConflict={
          deleteMutation.error === writeConflict ? writeConflict : null
        }
        writeError={deleteMutation.error === writeError ? writeError : null}
        onReloadAfterConflict={reloadAfterWriteConflict}
        isListFetching={listQuery.isFetching}
        onRetryWrite={retryLastWrite}
        onConfirm={() => {
          if (deletingBrand) deleteMutation.mutate(deletingBrand.id);
        }}
        onCancel={() => {
          setDeletingBrand(null);
          setDeleteConfirmText('');
        }}
      />
    </div>
  );
}

function DeleteConfirmationDialog({
  brand,
  confirmText,
  onConfirmTextChange,
  pending,
  writeConflict,
  writeError,
  onReloadAfterConflict,
  isListFetching,
  onRetryWrite,
  onConfirm,
  onCancel,
}: {
  brand: AdminBrand | null;
  confirmText: string;
  onConfirmTextChange: (value: string) => void;
  pending: boolean;
  writeConflict: ApiError | null;
  writeError: Error | null;
  onReloadAfterConflict: () => void;
  isListFetching: boolean;
  onRetryWrite: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (brand && inputRef.current) inputRef.current.focus();
  }, [brand]);

  if (!brand) return null;

  const expectedText = brand.name;
  const canConfirm = confirmText === expectedText && !pending;

  return (
    <Dialog
      open={!!brand}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除品牌</DialogTitle>
          <DialogDescription>
            此操作将软删除该记录。删除后不会出现在管理列表和官网中。
          </DialogDescription>
        </DialogHeader>
        {writeConflict && (
          <AdminConflictState
            message={writeConflict.message}
            onReload={onReloadAfterConflict}
            retrying={isListFetching}
            compact
          />
        )}
        {writeError && (
          <AdminErrorState
            error={writeError}
            onRetry={onRetryWrite}
            retrying={pending}
            title="操作失败"
            compact
          />
        )}
        <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm">
          <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
          <dl className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[72px_1fr]">
            <dt className="text-muted-foreground">目标品牌</dt>
            <dd className="min-w-0 font-medium break-words">{brand.name}</dd>
            <dt className="text-muted-foreground">操作后果</dt>
            <dd className="min-w-0 break-words">
              该品牌将被软删除，不再出现在管理列表和官网中。
            </dd>
          </dl>
        </div>
        <div className="space-y-1.5 py-2">
          <label className="text-sm font-medium" htmlFor="delete-brand-confirm">
            请输入品牌名称 <strong>{expectedText}</strong> 确认删除：
          </label>
          <Input
            ref={inputRef}
            id="delete-brand-confirm"
            value={confirmText}
            onChange={(event) => onConfirmTextChange(event.target.value)}
            autoComplete="off"
            placeholder={expectedText}
          />
        </div>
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

export const Route = createFileRoute('/admin/brand')({
  component: BrandPage,
});
