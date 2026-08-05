import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { tDynamic } from '@/core/i18n/dynamic';
import {
  apiDelete,
  ApiError,
  apiGet,
  apiPatch,
  apiPost,
  type PageResult,
} from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { useAdminWriteFeedback } from '@/hooks/use-admin-write-feedback';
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
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import {
  canRetryAdminMutation,
  isEditDetailReady,
  isEditFormReady,
  parseAdminMutationResponse,
  resolveDetailValidationBlock,
  shouldHydrateEditForm,
} from './-admin-edit-state';
import { parseAdminBrand, type AdminBrand } from './-brand-types';
import { sortOrderInputSchema } from './-content-editing-validation';
import { MediaAssetField } from './-media-asset-picker';

// ── Frozen API contract (API.md "案例、团队、品牌和社交账号" section) ──
// Endpoints: GET/POST /api/admin/brands, GET/PATCH/DELETE /api/admin/brands/:brandId
// Fields:   name, logoImageAssetId, websiteUrl, sortOrder, isActive
// Create defaults isActive=false; websiteUrl may be empty or HTTPS.
// PATCH body:   { name?, logoImageAssetId?, websiteUrl?, sortOrder?, isActive? }
// List filter:  isActive (boolean)

const PAGE_SIZE = 20;

type BrandFilter = '' | 'true' | 'false';
const BRAND_FILTERS: readonly {
  value: BrandFilter;
  labelKey: string;
}[] = [
  { value: '', labelKey: 'admin.brand.filter_all' },
  { value: 'true', labelKey: 'admin.brand.filter_active_only' },
  { value: 'false', labelKey: 'admin.brand.filter_inactive_only' },
];

const EMPTY_FORM = {
  name: '',
  logoImageAssetId: '',
  websiteUrl: '',
  sortOrder: '0',
  isActive: false,
};

const urlSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z.string().refine((value) => value === '' || /^https:\/\/.+/.test(value), {
      message: '必须以 https:// 开头，或留空',
    })
  );

export const brandSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, '品牌名称不能为空')
    .max(200, '品牌名称不能超过 200 个字符'),
  logoImageAssetId: z.string().trim(),
  websiteUrl: urlSchema,
  sortOrder: sortOrderInputSchema,
  isActive: z.boolean(),
});

function buildBrandUrl(brandId?: string) {
  return brandId
    ? `/api/admin/brands/${encodeURIComponent(brandId)}`
    : '/api/admin/brands';
}

function BrandPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('site-content.write') ?? false;
  const [page, setPage] = useState(1);
  const [brandFilter, setBrandFilter] = useState<BrandFilter>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<AdminBrand | null>(null);
  const [deletingBrand, setDeletingBrand] = useState<AdminBrand | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [hydratedEditId, setHydratedEditId] = useState<string | null>(null);
  const [validationBlockedId, setValidationBlockedId] = useState<string | null>(
    null
  );
  const {
    writeConflict,
    writeError,
    handleWriteError,
    clearWriteFeedback,
    reloadAfterWriteConflict,
    invalidateAfterMutation,
    retryWrite,
  } = useAdminWriteFeedback({
    reloadKeys: [['admin-brands']],
    invalidateKeys: [['admin-brands']],
  });

  // ── List query ──
  const listQuery = useQuery({
    queryKey: ['admin-brands', page, brandFilter],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (brandFilter !== '') params.set('isActive', brandFilter);
      return apiGet<PageResult<AdminBrand>>(`/api/admin/brands?${params}`);
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const editDetailQuery = useQuery({
    queryKey: ['admin-brand-detail', editingBrand?.id],
    queryFn: () =>
      apiGet<unknown>(
        `/api/admin/brands/${encodeURIComponent(editingBrand!.id)}`
      ).then(parseAdminBrand),
    enabled: Boolean(editingBrand),
    retry: false,
  });

  const editReady = isEditDetailReady({
    editingId: editingBrand?.id,
    detailId: editDetailQuery.data?.id,
    error: editDetailQuery.error,
    validationBlockedId,
  });
  const editFormReady = isEditFormReady({
    detailReady: editReady,
    editingId: editingBrand?.id,
    hydratedId: hydratedEditId,
  });

  useEffect(() => {
    setValidationBlockedId((blockedId) =>
      resolveDetailValidationBlock({
        blockedId,
        editingId: editingBrand?.id,
        detailId: editDetailQuery.data?.id,
        error: editDetailQuery.error,
        isSuccess: editDetailQuery.isSuccess,
      })
    );
  }, [
    editDetailQuery.data?.id,
    editDetailQuery.error,
    editDetailQuery.isSuccess,
    editingBrand?.id,
  ]);

  // ── Create form ──
  const createForm = useForm({
    defaultValues: EMPTY_FORM,
    validators: { onSubmit: brandSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync({
        name: value.name.trim(),
        logoImageAssetId: value.logoImageAssetId.trim() || null,
        websiteUrl: value.websiteUrl.trim() || null,
        sortOrder: Number(value.sortOrder),
        isActive: value.isActive,
      });
    },
  });

  // ── Edit form ──
  const editForm = useForm({
    defaultValues: EMPTY_FORM,
    validators: { onSubmit: brandSchema },
    onSubmit: async ({ value }) => {
      if (!editFormReady) return;
      if (!editingBrand) return;
      await editMutation.mutateAsync({
        brandId: editingBrand.id,
        name: value.name.trim(),
        logoImageAssetId: value.logoImageAssetId.trim() || null,
        websiteUrl: value.websiteUrl.trim() || null,
        sortOrder: Number(value.sortOrder),
        isActive: value.isActive,
      });
    },
  });

  useEffect(() => {
    if (!editingBrand || !editReady || !editDetailQuery.data) return;
    if (
      !shouldHydrateEditForm({
        editingId: editingBrand.id,
        detailId: editDetailQuery.data.id,
        hydratedId: hydratedEditId,
        isDirty: editForm.state.isDirty,
      })
    ) {
      return;
    }
    const brand = editDetailQuery.data;
    setEditingBrand(brand);
    editForm.reset({
      name: brand.name,
      logoImageAssetId: brand.logoImageAssetId ?? '',
      websiteUrl: brand.websiteUrl ?? '',
      sortOrder: String(brand.sortOrder),
      isActive: brand.isActive,
    });
    setHydratedEditId(brand.id);
  }, [
    editDetailQuery.data,
    editForm,
    editReady,
    editingBrand?.id,
    hydratedEditId,
  ]);

  function handleMutationError(error: Error, brandId: string) {
    handleWriteError(error);
    if (canRetryAdminMutation(error)) return;
    setHydratedEditId(null);
    setEditingBrand(null);
    void queryClient.invalidateQueries({
      queryKey: ['admin-brand-detail', brandId],
    });
    invalidateAfterMutation();
  }

  // ── Mutations ──
  const createMutation = useMutation({
    mutationFn: (body: {
      name: string;
      logoImageAssetId: string | null;
      websiteUrl: string | null;
      sortOrder: number;
      isActive: boolean;
    }) => apiPost<AdminBrand>(buildBrandUrl(), body),
    onSuccess: () => {
      toast.success(m['admin.brand.created']());
      setCreateOpen(false);
      createForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const editMutation = useMutation({
    mutationFn: (input: {
      brandId: string;
      name: string;
      logoImageAssetId: string | null;
      websiteUrl: string | null;
      sortOrder: number;
      isActive: boolean;
    }) => {
      const { brandId, ...body } = input;
      return apiPatch<unknown>(buildBrandUrl(brandId), body).then((response) =>
        parseAdminMutationResponse(response, parseAdminBrand)
      );
    },
    onSuccess: (updated: AdminBrand) => {
      queryClient.setQueryData(['admin-brand-detail', updated.id], updated);
      toast.success(m['admin.brand.updated']());
      setHydratedEditId(null);
      setEditingBrand(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, input) => handleMutationError(error, input.brandId),
  });

  const toggleMutation = useMutation({
    mutationFn: (input: { brandId: string; isActive: boolean }) =>
      apiPatch<unknown>(buildBrandUrl(input.brandId), {
        isActive: input.isActive,
      }).then((response) =>
        parseAdminMutationResponse(response, parseAdminBrand)
      ),
    onSuccess: (updated: AdminBrand) => {
      queryClient.setQueryData(['admin-brand-detail', updated.id], updated);
      toast.success(m['admin.brand.updated']());
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, input) => handleMutationError(error, input.brandId),
  });

  const deleteMutation = useMutation({
    mutationFn: (brandId: string) =>
      apiDelete<AdminBrand>(buildBrandUrl(brandId)),
    onSuccess: () => {
      toast.success(m['admin.brand.deleted']());
      setDeletingBrand(null);
      setDeleteConfirmName('');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  // ── Helpers ──
  function openEdit(brand: AdminBrand) {
    clearWriteFeedback();
    editMutation.reset();
    setHydratedEditId(null);
    editForm.reset(EMPTY_FORM);
    setEditingBrand(brand);
  }

  function openDelete(brand: AdminBrand) {
    clearWriteFeedback();
    deleteMutation.reset();
    setDeleteConfirmName('');
    setDeletingBrand(brand);
  }

  function closeCreateDialog() {
    if (createMutation.isPending) return;
    createMutation.reset();
    createForm.reset();
    setCreateOpen(false);
  }

  function closeEditDialog() {
    if (editMutation.isPending) return;
    editMutation.reset();
    setHydratedEditId(null);
    editForm.reset(EMPTY_FORM);
    setEditingBrand(null);
  }

  function closeDeleteDialog() {
    if (deleteMutation.isPending) return;
    deleteMutation.reset();
    setDeletingBrand(null);
    setDeleteConfirmName('');
  }

  function retryLastWrite() {
    if (writeError && !canRetryAdminMutation(writeError)) return;
    retryWrite([createMutation, editMutation, toggleMutation, deleteMutation]);
  }

  const hasOpenWriteDialog =
    createOpen || Boolean(editingBrand || deletingBrand);
  const allMutationsPending =
    createMutation.isPending ||
    editMutation.isPending ||
    toggleMutation.isPending ||
    deleteMutation.isPending;

  // ── Table columns ──
  const columns: Column<AdminBrand>[] = [
    {
      id: 'name',
      header: m['admin.brand.name_col'](),
      cell: (brand) => (
        <span className="max-w-[320px] min-w-[140px] font-medium">
          {brand.name}
        </span>
      ),
    },
    {
      id: 'logo',
      header: m['admin.brand.logo_col'](),
      cell: (brand) => (
        <span className="text-muted-foreground font-mono text-xs">
          {brand.logoImageAssetId ?? '—'}
        </span>
      ),
    },
    {
      id: 'websiteUrl',
      header: m['admin.brand.website_col'](),
      cell: (brand) =>
        brand.websiteUrl ? (
          <a
            href={brand.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary max-w-[200px] truncate text-sm underline underline-offset-2"
            title={brand.websiteUrl}
          >
            {brand.websiteUrl}
          </a>
        ) : (
          <span className="text-muted-foreground text-sm">—</span>
        ),
    },
    {
      id: 'sortOrder',
      header: m['admin.brand.sort_col'](),
      className: 'text-right',
      cell: (brand) => (
        <span className="text-muted-foreground font-mono text-sm">
          {brand.sortOrder}
        </span>
      ),
    },
    {
      id: 'isActive',
      header: m['admin.brand.status_col'](),
      cell: (brand) =>
        brand.isActive ? (
          <Badge variant="default">{m['admin.brand.active_true']()}</Badge>
        ) : (
          <Badge variant="secondary">{m['admin.brand.active_false']()}</Badge>
        ),
    },
    {
      id: 'actions',
      header: m['admin.brand.actions_col'](),
      enableHiding: false,
      className: 'w-[132px]',
      cell: (brand) =>
        canWrite ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-8"
              onClick={() => openEdit(brand)}
              aria-label={`编辑品牌 ${brand.name}`}
              title={`编辑 ${brand.name}`}
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-8"
              onClick={() =>
                toggleMutation.mutate({
                  brandId: brand.id,
                  isActive: !brand.isActive,
                })
              }
              disabled={toggleMutation.isPending}
              aria-label={
                brand.isActive
                  ? m['admin.brand.deactivate']()
                  : m['admin.brand.activate']()
              }
              title={
                brand.isActive
                  ? m['admin.brand.deactivate']()
                  : m['admin.brand.activate']()
              }
            >
              {brand.isActive ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-8"
              onClick={() => openDelete(brand)}
              aria-label={`删除品牌 ${brand.name}`}
              title={`删除 ${brand.name}`}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">仅可查看</span>
        ),
    },
  ];

  // ── Shared form fields (create & edit) ──
  function BrandFormFields({
    form,
    disabled,
  }: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    form: typeof createForm;
    disabled: boolean;
  }) {
    return (
      <>
        <form.Field name="name">
          {(field) => (
            <TextField
              field={field}
              label={m['admin.brand.name_field']()}
              placeholder={m['admin.brand.name_placeholder']()}
              required
              disabled={disabled}
            />
          )}
        </form.Field>
        <form.Field name="logoImageAssetId">
          {(field) => (
            <MediaAssetField field={field} label="Logo 素材标识" kind="image" />
          )}
        </form.Field>
        <form.Field name="websiteUrl">
          {(field) => (
            <TextField
              field={field}
              label={m['admin.brand.website_field']()}
              placeholder={m['admin.brand.website_placeholder']()}
              disabled={disabled}
            />
          )}
        </form.Field>
        <form.Field name="sortOrder">
          {(field) => (
            <TextField
              field={field}
              label={m['admin.brand.sort_field']()}
              placeholder={m['admin.brand.sort_placeholder']()}
              type="number"
              disabled={disabled}
            />
          )}
        </form.Field>
        <form.Field name="isActive">
          {(field) => (
            <div className="space-y-2">
              <Label htmlFor={field.name}>
                {m['admin.brand.active_field']()}
              </Label>
              <Select
                value={field.state.value === true ? 'true' : 'false'}
                onValueChange={(value) => field.handleChange(value === 'true')}
                disabled={disabled}
              >
                <SelectTrigger id={field.name} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="false">
                    {m['admin.brand.active_false']()}
                  </SelectItem>
                  <SelectItem value="true">
                    {m['admin.brand.active_true']()}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>
      </>
    );
  }

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title={m['admin.brand.title']()}
        description={m['admin.brand.description']()}
        action={
          canWrite ? (
            <Button
              onClick={() => {
                createMutation.reset();
                createForm.reset();
                setCreateOpen(true);
              }}
              disabled={createMutation.isPending}
            >
              <Plus className="size-4" />
              {m['admin.brand.create']()}
            </Button>
          ) : undefined
        }
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource={m['admin.brand.title']()} />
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
          onRetry={
            canRetryAdminMutation(writeError) ? retryLastWrite : undefined
          }
          retrying={allMutationsPending}
          title="操作失败"
        />
      )}

      {/* ── isActive filter ── */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-sm font-medium">
              {m['admin.brand.filter_active']()}
            </Label>
            <div className="flex gap-1 rounded-lg border p-0.5">
              {BRAND_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => {
                    setBrandFilter(filter.value);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
                    brandFilter === filter.value
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tDynamic(filter.labelKey)}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Data table ── */}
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
            tableLabel={m['admin.brand.title']()}
            emptyText={m['admin.brand.no_data']()}
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      {/* ── Create dialog ── */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateDialog();
          else setCreateOpen(true);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m['admin.brand.create_title']()}</DialogTitle>
            <DialogDescription>
              {m['admin.brand.create_description']()}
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
              onRetry={
                canRetryAdminMutation(writeError) ? retryLastWrite : undefined
              }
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
            className="space-y-4 py-2"
          >
            <BrandFormFields
              form={createForm}
              disabled={createMutation.isPending}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeCreateDialog}
                disabled={createMutation.isPending}
              >
                {m['admin.categories.cancel']()}
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {m['admin.categories.save']()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Edit dialog ── */}
      <Dialog
        open={!!editingBrand}
        onOpenChange={(open) => !open && closeEditDialog()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m['admin.brand.edit_title']()}</DialogTitle>
            <DialogDescription>
              {m['admin.brand.edit_description']()}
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
              onRetry={
                canRetryAdminMutation(writeError) ? retryLastWrite : undefined
              }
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
            className="space-y-4 py-2"
          >
            {editingBrand && editDetailQuery.isPending && (
              <p className="text-muted-foreground py-6 text-sm" role="status">
                正在加载完整内容...
              </p>
            )}
            {editingBrand && editDetailQuery.isError && (
              <AdminErrorState
                error={editDetailQuery.error}
                onRetry={() => editDetailQuery.refetch()}
                retrying={editDetailQuery.isFetching}
                title="编辑内容加载失败"
                compact
              />
            )}
            {editFormReady && (
              <BrandFormFields
                form={editForm}
                disabled={editMutation.isPending}
              />
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeEditDialog}
                disabled={editMutation.isPending}
              >
                {m['admin.categories.cancel']()}
              </Button>
              <Button
                type="submit"
                disabled={editMutation.isPending || !editFormReady}
              >
                {m['admin.categories.save']()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation dialog ── */}
      <DeleteConfirmationDialog
        brand={deletingBrand}
        confirmText={deleteConfirmName}
        onConfirmTextChange={setDeleteConfirmName}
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
        onCancel={closeDeleteDialog}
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
          <DialogTitle>{m['admin.brand.delete_title']()}</DialogTitle>
          <DialogDescription>
            {m['admin.brand.delete_consequence']()}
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
              {m['admin.brand.delete_consequence']()}
            </dd>
          </dl>
        </div>
        <div className="space-y-1.5 py-2">
          <label className="text-sm font-medium" htmlFor="delete-brand-confirm">
            {m['admin.brand.delete_confirm']({ name: expectedText })}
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
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {m['admin.categories.cancel']()}
          </Button>
          <Button
            variant="destructive"
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            <Trash2 className="size-4" />
            {m['admin.brand.delete_title']()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const Route = createFileRoute('/admin/brand')({
  component: BrandPage,
});
