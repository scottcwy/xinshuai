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
  pageQuery,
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

import {
  canRetryAdminMutation,
  isEditDetailReady,
  isEditFormReady,
  parseAdminMutationResponse,
  reconcileActiveListCaches,
  resolveDetailValidationBlock,
  shouldHydrateEditForm,
} from './-admin-edit-state';
import { sortOrderInputSchema } from './-content-editing-validation';
import { MediaAssetField } from './-media-asset-picker';
import {
  parseAdminSocialAccount,
  type AdminSocialAccount,
} from './-social-account-types';

const PAGE_SIZE = 10;

export const socialAccountSchema = z.object({
  name: z.string().min(1, '名称不能为空').max(100, '名称最多100个字符'),
  logoImageAssetId: z
    .string()
    .max(100, 'Logo 素材标识最多100个字符')
    .optional(),
  url: z
    .string()
    .max(2000, '链接最多2000个字符')
    .refine((value) => value === '' || /^https:\/\/.+/.test(value), {
      message: '链接必须以 https:// 开头',
    })
    .optional(),
  sortOrder: sortOrderInputSchema,
});

type SocialAccountForm = z.infer<typeof socialAccountSchema>;
const emptyForm: SocialAccountForm = {
  name: '',
  logoImageAssetId: '',
  url: '',
  sortOrder: '0',
};

type IsActiveFilter = 'all' | 'active' | 'inactive';

function SocialLinksPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('site-content.write') ?? false;
  const [page, setPage] = useState(1);
  const [isActiveFilter, setIsActiveFilter] = useState<IsActiveFilter>('all');

  // Dialogs
  const [createOpen, setCreateOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<AdminSocialAccount | null>(null);
  const [deletingAccount, setDeletingAccount] =
    useState<AdminSocialAccount | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [hydratedEditId, setHydratedEditId] = useState<string | null>(null);
  const [validationBlockedId, setValidationBlockedId] = useState<string | null>(
    null
  );

  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);

  // Reset page on filter change
  useEffect(() => {
    setPage(1);
  }, [isActiveFilter]);

  const listQueryKey = ['admin-social-accounts', page, isActiveFilter];

  const listQuery = useQuery({
    queryKey: listQueryKey,
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (isActiveFilter === 'active') params.set('isActive', 'true');
      if (isActiveFilter === 'inactive') params.set('isActive', 'false');
      return apiGet<PageResult<AdminSocialAccount>>(
        `/api/admin/social-accounts?${params}`
      );
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const editDetailQuery = useQuery({
    queryKey: ['admin-social-account-detail', editingAccount?.id],
    queryFn: () =>
      apiGet<unknown>(
        `/api/admin/social-accounts/${encodeURIComponent(editingAccount!.id)}`
      ).then(parseAdminSocialAccount),
    enabled: Boolean(editingAccount),
    retry: false,
  });

  const editReady = isEditDetailReady({
    editingId: editingAccount?.id,
    detailId: editDetailQuery.data?.id,
    error: editDetailQuery.error,
    validationBlockedId,
  });
  const editFormReady = isEditFormReady({
    detailReady: editReady,
    editingId: editingAccount?.id,
    hydratedId: hydratedEditId,
  });

  useEffect(() => {
    setValidationBlockedId((blockedId) =>
      resolveDetailValidationBlock({
        blockedId,
        editingId: editingAccount?.id,
        detailId: editDetailQuery.data?.id,
        error: editDetailQuery.error,
        isSuccess: editDetailQuery.isSuccess,
      })
    );
  }, [
    editDetailQuery.data?.id,
    editDetailQuery.error,
    editDetailQuery.isSuccess,
    editingAccount?.id,
  ]);

  function handleWriteError(error: Error) {
    if (error instanceof ApiError && error.isConflict) {
      setWriteConflict(error);
      setWriteError(null);
      return;
    }
    setWriteError(error);
  }

  function reloadAfterWriteConflict() {
    setWriteConflict(null);
    void queryClient.refetchQueries({ queryKey: ['admin-social-accounts'] });
  }

  function clearWriteFeedback() {
    setWriteConflict(null);
    setWriteError(null);
  }

  function invalidateAfterMutation() {
    queryClient.invalidateQueries({ queryKey: ['admin-social-accounts'] });
  }

  function handleMutationError(error: Error, id: string) {
    handleWriteError(error);
    if (canRetryAdminMutation(error)) return;
    setHydratedEditId(null);
    setEditingAccount(null);
    void queryClient.invalidateQueries({
      queryKey: ['admin-social-account-detail', id],
    });
    invalidateAfterMutation();
  }

  // ── Create Form ──
  const createForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: socialAccountSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync({
        name: value.name.trim(),
        logoImageAssetId: value.logoImageAssetId?.trim() || null,
        url: value.url?.trim() || null,
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: (body: {
      name: string;
      logoImageAssetId: string | null;
      url: string | null;
      sortOrder: number;
    }) => apiPost('/api/admin/social-accounts', body),
    onSuccess: () => {
      toast.success('社交账号已创建');
      setCreateOpen(false);
      createForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  // ── Edit Form ──
  const editForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: socialAccountSchema },
    onSubmit: async ({ value }) => {
      if (!editFormReady) return;
      if (!editingAccount) return;
      await editMutation.mutateAsync({
        id: editingAccount.id,
        name: value.name.trim(),
        logoImageAssetId: value.logoImageAssetId?.trim() || null,
        url: value.url?.trim() || null,
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  useEffect(() => {
    if (!editingAccount || !editReady || !editDetailQuery.data) return;
    if (
      !shouldHydrateEditForm({
        editingId: editingAccount.id,
        detailId: editDetailQuery.data.id,
        hydratedId: hydratedEditId,
        isDirty: editForm.state.isDirty,
      })
    ) {
      return;
    }
    const account = editDetailQuery.data;
    setEditingAccount(account);
    editForm.reset({
      name: account.name,
      logoImageAssetId: account.logoImageAssetId ?? '',
      url: account.url ?? '',
      sortOrder: String(account.sortOrder),
    });
    setHydratedEditId(account.id);
  }, [
    editDetailQuery.data,
    editForm,
    editReady,
    editingAccount?.id,
    hydratedEditId,
  ]);

  const editMutation = useMutation({
    mutationFn: (body: {
      id: string;
      name: string;
      logoImageAssetId: string | null;
      url: string | null;
      sortOrder: number;
    }) =>
      apiPatch<unknown>(
        `/api/admin/social-accounts/${encodeURIComponent(body.id)}`,
        {
          name: body.name,
          logoImageAssetId: body.logoImageAssetId,
          url: body.url,
          sortOrder: body.sortOrder,
        }
      ).then((response) =>
        parseAdminMutationResponse(response, parseAdminSocialAccount)
      ),
    onSuccess: (updated: AdminSocialAccount) => {
      queryClient.setQueryData(
        ['admin-social-account-detail', updated.id],
        updated
      );
      toast.success('社交账号已更新');
      setHydratedEditId(null);
      setEditingAccount(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, body) => handleMutationError(error, body.id),
  });

  // ── Toggle isActive ──
  const toggleActiveMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      apiPatch<unknown>(
        `/api/admin/social-accounts/${encodeURIComponent(vars.id)}`,
        { isActive: vars.isActive }
      ).then((response) =>
        parseAdminMutationResponse(response, parseAdminSocialAccount)
      ),
    onSuccess: (updated: AdminSocialAccount) => {
      setEditingAccount((current) =>
        current?.id === updated.id ? updated : current
      );
      reconcileActiveListCaches(
        queryClient,
        ['admin-social-accounts'],
        updated,
        !updated.isActive
      );
      queryClient.setQueryData(
        ['admin-social-account-detail', updated.id],
        updated
      );
      toast.success(updated.isActive ? '社交账号已启用' : '社交账号已停用');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, vars) => handleMutationError(error, vars.id),
  });

  // ── Delete ──
  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete(`/api/admin/social-accounts/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success('社交账号已删除');
      setDeletingAccount(null);
      setDeleteConfirmText('');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  function openEdit(account: AdminSocialAccount) {
    clearWriteFeedback();
    editMutation.reset();
    setHydratedEditId(null);
    editForm.reset(emptyForm);
    setEditingAccount(account);
  }

  function closeEditDialog() {
    if (editMutation.isPending || toggleActiveMutation.isPending) return;
    editMutation.reset();
    setHydratedEditId(null);
    editForm.reset(emptyForm);
    setEditingAccount(null);
  }

  function openDelete(account: AdminSocialAccount) {
    clearWriteFeedback();
    setDeleteConfirmText('');
    setDeletingAccount(account);
  }

  function retryLastWrite() {
    if (writeError && !canRetryAdminMutation(writeError)) return;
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

  function renderWriteState(
    mutations: readonly { error: Error | null; isPending: boolean }[]
  ) {
    const conflictMutation = mutations.find(
      (mutation) => mutation.error === writeConflict
    );
    const errorMutation = mutations.find(
      (mutation) => mutation.error === writeError
    );
    return (
      <>
        {conflictMutation && writeConflict && (
          <AdminConflictState
            message={writeConflict.message}
            onReload={reloadAfterWriteConflict}
            retrying={listQuery.isFetching}
            compact
          />
        )}
        {errorMutation && writeError && (
          <AdminErrorState
            error={writeError}
            onRetry={
              canRetryAdminMutation(writeError) ? retryLastWrite : undefined
            }
            retrying={mutations.some((mutation) => mutation.isPending)}
            title="操作失败"
            compact
          />
        )}
      </>
    );
  }

  const hasOpenWriteDialog =
    createOpen || Boolean(editingAccount || deletingAccount);

  // Locked ref to avoid invoking stale dialog writes after close
  const allMutationsPending =
    createMutation.isPending ||
    editMutation.isPending ||
    toggleActiveMutation.isPending ||
    deleteMutation.isPending;

  const columns: Column<AdminSocialAccount>[] = [
    {
      id: 'name',
      header: '名称',
      cell: (account) => (
        <div className="max-w-[280px] min-w-[140px]">
          <span className="font-medium">{account.name}</span>
          {account.url && (
            <a
              href={account.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground mt-1 flex items-center gap-1 truncate text-xs hover:underline"
            >
              <ExternalLink className="size-3 shrink-0" />
              <span className="truncate">{account.url}</span>
            </a>
          )}
        </div>
      ),
    },
    {
      id: 'logoImageAssetId',
      header: '素材标识',
      cell: (account) =>
        account.logoImageAssetId ? (
          <span className="font-mono text-xs">{account.logoImageAssetId}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: 'sortOrder',
      header: '排序',
      cell: (account) => account.sortOrder,
    },
    {
      id: 'isActive',
      header: '状态',
      cell: (account) => (
        <Badge variant={account.isActive ? 'default' : 'secondary'}>
          {account.isActive ? '已激活' : '未激活'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[100px]',
      cell: (account) =>
        canWrite ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openEdit(account)}
              aria-label={`编辑 ${account.name}`}
              title={`编辑 ${account.name}`}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openDelete(account)}
              aria-label={`删除 ${account.name}`}
              title={`删除 ${account.name}`}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">仅可查看</span>
        ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="社交账号"
        description="维护官网展示的社交账号、Logo 图片、链接、排序和显隐。"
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
                新建社交账号
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>新建社交账号</DialogTitle>
                  <DialogDescription>
                    创建后默认为未激活状态，需要手动激活才能在官网展示。
                  </DialogDescription>
                </DialogHeader>
                {renderWriteState([createMutation])}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    createForm.handleSubmit();
                  }}
                >
                  <div className="space-y-4 py-4">
                    <createForm.Field name="name">
                      {(field) => (
                        <TextField
                          field={field}
                          label="名称"
                          placeholder="如：微信公众号"
                        />
                      )}
                    </createForm.Field>
                    <createForm.Field name="logoImageAssetId">
                      {(field) => (
                        <MediaAssetField
                          field={field}
                          label="Logo 图片"
                          kind="image"
                        />
                      )}
                    </createForm.Field>
                    <createForm.Field name="url">
                      {(field) => (
                        <TextField
                          field={field}
                          label="链接"
                          placeholder="https://..."
                          autoComplete="url"
                        />
                      )}
                    </createForm.Field>
                    <createForm.Field name="sortOrder">
                      {(field) => (
                        <TextField
                          field={field}
                          label="排序"
                          type="number"
                          placeholder="0"
                        />
                      )}
                    </createForm.Field>
                  </div>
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
        <AdminReadOnlyNotice resource="社交账号" />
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

      {/* isActive filter */}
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
            rowKey={(account) => account.id}
            columnPreferenceKey="social-accounts"
            tableLabel="社交账号列表"
            emptyText="暂无社交账号。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog
        open={!!editingAccount}
        onOpenChange={(v) => !v && closeEditDialog()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑社交账号</DialogTitle>
            <DialogDescription>
              修改社交账号的名称、Logo 图片、链接或排序。
            </DialogDescription>
          </DialogHeader>
          {renderWriteState([editMutation, toggleActiveMutation])}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              editForm.handleSubmit();
            }}
          >
            {editingAccount && editDetailQuery.isPending && (
              <p className="text-muted-foreground py-6 text-sm" role="status">
                正在加载完整内容...
              </p>
            )}
            {editingAccount && editDetailQuery.isError && (
              <AdminErrorState
                error={editDetailQuery.error}
                onRetry={() => editDetailQuery.refetch()}
                retrying={editDetailQuery.isFetching}
                title="编辑内容加载失败"
                compact
              />
            )}
            {editFormReady && (
              <div className="space-y-4 py-4">
                <editForm.Field name="name">
                  {(field) => (
                    <TextField
                      field={field}
                      label="名称"
                      placeholder="如：微信公众号"
                    />
                  )}
                </editForm.Field>
                <editForm.Field name="logoImageAssetId">
                  {(field) => (
                    <MediaAssetField
                      field={field}
                      label="Logo 图片"
                      kind="image"
                    />
                  )}
                </editForm.Field>
                <editForm.Field name="url">
                  {(field) => (
                    <TextField
                      field={field}
                      label="链接"
                      placeholder="https://..."
                      autoComplete="url"
                    />
                  )}
                </editForm.Field>
                <editForm.Field name="sortOrder">
                  {(field) => (
                    <TextField
                      field={field}
                      label="排序"
                      type="number"
                      placeholder="0"
                    />
                  )}
                </editForm.Field>
                {/* isActive toggle inside edit dialog */}
                {editingAccount && (
                  <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                    <div>
                      <p className="text-sm font-medium">激活状态</p>
                      <p className="text-muted-foreground text-xs">
                        {editingAccount.isActive
                          ? '当前在官网展示中'
                          : '当前不可见'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        toggleActiveMutation.mutate({
                          id: editingAccount.id,
                          isActive: !editingAccount.isActive,
                        });
                      }}
                      disabled={
                        toggleActiveMutation.isPending || !editFormReady
                      }
                      aria-label={
                        editingAccount.isActive ? '设为未激活' : '设为激活'
                      }
                      title={
                        editingAccount.isActive ? '设为未激活' : '设为激活'
                      }
                    >
                      {editingAccount.isActive ? '停用' : '激活'}
                    </Button>
                  </div>
                )}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeEditDialog}>
                取消
              </Button>
              <Button
                type="submit"
                disabled={editMutation.isPending || !editFormReady}
              >
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog with typed confirmation */}
      <DeleteConfirmationDialog
        account={deletingAccount}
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
          if (!deletingAccount) return;
          deleteMutation.mutate(deletingAccount.id);
        }}
        onCancel={() => {
          setDeletingAccount(null);
          setDeleteConfirmText('');
        }}
      />
    </div>
  );
}

function DeleteConfirmationDialog({
  account,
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
  account: AdminSocialAccount | null;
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
    if (account && inputRef.current) {
      inputRef.current.focus();
    }
  }, [account]);

  if (!account) return null;

  const expectedText = account.name;
  const canConfirm = confirmText === expectedText && !pending;

  return (
    <Dialog
      open={!!account}
      onOpenChange={(v) => {
        if (!v) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除社交账号</DialogTitle>
          <DialogDescription>
            删除后，该记录将不再展示，但仍可恢复。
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
        {account && (
          <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm">
            <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
            <dl className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[72px_1fr]">
              <dt className="text-muted-foreground">目标账号</dt>
              <dd className="min-w-0 font-medium break-words">
                {account.name}
              </dd>
              <dt className="text-muted-foreground">操作后果</dt>
              <dd className="min-w-0 break-words">
                删除后，该社交账号将不再出现在管理列表和官网中。
              </dd>
            </dl>
          </div>
        )}
        <div className="space-y-1.5 py-2">
          <label
            className="text-sm font-medium"
            htmlFor="delete-social-confirm"
          >
            请输入账号名称 <strong>{expectedText}</strong> 确认删除：
          </label>
          <Input
            ref={inputRef}
            id="delete-social-confirm"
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

export const Route = createFileRoute('/admin/social-links')({
  component: SocialLinksPage,
});
