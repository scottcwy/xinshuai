import { useEffect, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  type PageResult,
} from '@/lib/api-client';
import { useAdminWriteFeedback } from '@/hooks/use-admin-write-feedback';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { adminErrorMessage } from '@/components/admin/admin-labels';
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

import {
  canRetryAdminMutation,
  isEditDetailReady,
  isEditFormReady,
  parseAdminMutationResponse,
  resolveDetailValidationBlock,
  shouldHydrateEditForm,
} from './-admin-edit-state';
import { DeleteConfirmationDialog } from './-cases-delete-dialog';
import { renderPortfolioFields } from './-cases-form-fields';
import {
  emptyForm,
  PAGE_SIZE,
  portfolioSchema,
  toFormValue,
  toRequestValue,
  type IsActiveFilter,
} from './-cases-shared';
import {
  parseAdminPortfolioCase,
  type AdminPortfolioCase,
} from './-portfolio-types';

function CasesPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('site-content.write') ?? false;
  const [page, setPage] = useState(1);
  const [isActiveFilter, setIsActiveFilter] = useState<IsActiveFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCase, setEditingCase] = useState<AdminPortfolioCase | null>(
    null
  );
  const [deletingCase, setDeletingCase] = useState<AdminPortfolioCase | null>(
    null
  );
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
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
    reloadKeys: [['admin-portfolio']],
    invalidateKeys: [['admin-portfolio']],
  });

  useEffect(() => {
    setPage(1);
  }, [isActiveFilter]);

  const listQuery = useQuery({
    queryKey: ['admin-portfolio', page, isActiveFilter],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (isActiveFilter === 'active') params.set('isActive', 'true');
      if (isActiveFilter === 'inactive') params.set('isActive', 'false');
      return apiGet<PageResult<AdminPortfolioCase>>(
        `/api/admin/portfolio?${params}`
      );
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const editDetailQuery = useQuery({
    queryKey: ['admin-portfolio-detail', editingCase?.id],
    queryFn: () =>
      apiGet<unknown>(
        `/api/admin/portfolio/${encodeURIComponent(editingCase!.id)}`
      ).then(parseAdminPortfolioCase),
    enabled: Boolean(editingCase),
    retry: false,
  });

  const editReady = isEditDetailReady({
    editingId: editingCase?.id,
    detailId: editDetailQuery.data?.id,
    error: editDetailQuery.error,
    validationBlockedId,
  });
  const editFormReady = isEditFormReady({
    detailReady: editReady,
    editingId: editingCase?.id,
    hydratedId: hydratedEditId,
  });

  useEffect(() => {
    setValidationBlockedId((blockedId) =>
      resolveDetailValidationBlock({
        blockedId,
        editingId: editingCase?.id,
        detailId: editDetailQuery.data?.id,
        error: editDetailQuery.error,
        isSuccess: editDetailQuery.isSuccess,
      })
    );
  }, [
    editDetailQuery.data?.id,
    editDetailQuery.error,
    editDetailQuery.isSuccess,
    editingCase?.id,
  ]);

  const createForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: portfolioSchema },
    onSubmitInvalid: () => toast.error('案例保存失败：请检查必填字段和格式'),
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync(toRequestValue(value, false));
    },
  });

  const editForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: portfolioSchema },
    onSubmitInvalid: () => toast.error('案例保存失败：请检查必填字段和格式'),
    onSubmit: async ({ value }) => {
      if (!editFormReady) return;
      if (!editingCase) return;
      await editMutation.mutateAsync({
        id: editingCase.id,
        ...toRequestValue(value, editingCase.isActive),
      });
    },
  });

  useEffect(() => {
    if (!editingCase || !editReady || !editDetailQuery.data) return;
    if (
      !shouldHydrateEditForm({
        editingId: editingCase.id,
        detailId: editDetailQuery.data.id,
        hydratedId: hydratedEditId,
        isDirty: editForm.state.isDirty,
      })
    ) {
      return;
    }
    const portfolioCase = editDetailQuery.data;
    setEditingCase(portfolioCase);
    editForm.reset(toFormValue(portfolioCase));
    setHydratedEditId(portfolioCase.id);
  }, [
    editDetailQuery.data,
    editForm,
    editReady,
    editingCase?.id,
    hydratedEditId,
  ]);

  function handleMutationError(error: Error, id?: string) {
    handleWriteError(error);
    if (!id || canRetryAdminMutation(error)) return;
    setHydratedEditId(null);
    setEditingCase(null);
    void queryClient.invalidateQueries({
      queryKey: ['admin-portfolio-detail', id],
    });
    invalidateAfterMutation();
  }

  function handleCaseSaveError(error: Error, id?: string) {
    handleMutationError(error, id);
    toast.error(
      canRetryAdminMutation(error)
        ? '案例保存失败：' + adminErrorMessage(error)
        : error.message
    );
  }

  const createMutation = useMutation({
    mutationFn: (body: ReturnType<typeof toRequestValue>) =>
      apiPost('/api/admin/portfolio', body),
    onSuccess: () => {
      toast.success('案例已创建');
      setCreateOpen(false);
      createForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error) => handleCaseSaveError(error),
  });

  const editMutation = useMutation({
    mutationFn: (body: ReturnType<typeof toRequestValue> & { id: string }) =>
      apiPatch<unknown>(`/api/admin/portfolio/${encodeURIComponent(body.id)}`, {
        category: body.category,
        classification: body.classification,
        title: body.title,
        client: body.client,
        completedMonth: body.completedMonth,
        lead: body.lead,
        coverImageAssetId: body.coverImageAssetId,
        videoAssetId: body.videoAssetId,
        overview: body.overview,
        sections: body.sections,
        sortOrder: body.sortOrder,
      }).then((response) =>
        parseAdminMutationResponse(response, parseAdminPortfolioCase)
      ),
    onSuccess: (updated: AdminPortfolioCase) => {
      queryClient.setQueryData(['admin-portfolio-detail', updated.id], updated);
      toast.success('案例已更新');
      setHydratedEditId(null);
      setEditingCase(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, body) => handleCaseSaveError(error, body.id),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      apiPatch<unknown>(`/api/admin/portfolio/${encodeURIComponent(vars.id)}`, {
        isActive: vars.isActive,
      }).then((response) =>
        parseAdminMutationResponse(response, parseAdminPortfolioCase)
      ),
    onSuccess: (updated: AdminPortfolioCase) => {
      setEditingCase((current) =>
        current?.id === updated.id ? updated : current
      );
      queryClient.setQueryData(['admin-portfolio-detail', updated.id], updated);
      toast.success('状态已更新');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, vars) => handleMutationError(error, vars.id),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete(`/api/admin/portfolio/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success('案例已删除');
      setDeletingCase(null);
      setDeleteConfirmText('');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  function openEdit(item: AdminPortfolioCase) {
    clearWriteFeedback();
    setHydratedEditId(null);
    editForm.reset(emptyForm);
    setEditingCase(item);
  }

  function closeEditDialog() {
    if (editMutation.isPending || toggleActiveMutation.isPending) return;
    editMutation.reset();
    toggleActiveMutation.reset();
    setHydratedEditId(null);
    editForm.reset(emptyForm);
    setEditingCase(null);
  }

  function openDelete(item: AdminPortfolioCase) {
    clearWriteFeedback();
    setDeleteConfirmText('');
    setDeletingCase(item);
  }

  function retryLastWrite() {
    if (writeError && !canRetryAdminMutation(writeError)) return;
    retryWrite([
      createMutation,
      editMutation,
      toggleActiveMutation,
      deleteMutation,
    ]);
  }

  const hasOpenWriteDialog = createOpen || Boolean(editingCase || deletingCase);
  const allMutationsPending =
    createMutation.isPending ||
    editMutation.isPending ||
    toggleActiveMutation.isPending ||
    deleteMutation.isPending;

  const columns: Column<AdminPortfolioCase>[] = [
    {
      id: 'title',
      header: '案例',
      cell: (item) => (
        <div className="max-w-[340px] min-w-[180px]">
          <p className="font-medium break-words">{item.title}</p>
          <p className="text-muted-foreground mt-1 text-xs break-words">
            {item.client || '未填写客户'} · {item.completedMonth}
          </p>
        </div>
      ),
    },
    {
      id: 'category',
      header: '类别',
      cell: (item) => (
        <div className="min-w-[120px] space-y-1">
          <Badge variant="outline">{item.category}</Badge>
          <p className="text-muted-foreground text-xs break-words">
            {item.classification}
          </p>
        </div>
      ),
    },
    {
      id: 'lead',
      header: '负责人',
      cell: (item) => item.lead || '—',
    },
    {
      id: 'sortOrder',
      header: '排序',
      cell: (item) => item.sortOrder,
    },
    {
      id: 'isActive',
      header: '状态',
      cell: (item) => (
        <Badge variant={item.isActive ? 'default' : 'secondary'}>
          {item.isActive ? '已激活' : '未激活'}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[100px]',
      cell: (item) =>
        canWrite ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openEdit(item)}
              aria-label={`编辑 ${item.title}`}
              title={`编辑 ${item.title}`}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openDelete(item)}
              aria-label={`删除 ${item.title}`}
              title={`删除 ${item.title}`}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ) : (
          <span className="text-muted-foreground text-xs">仅可查看</span>
        ),
    },
  ];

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

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="案例管理"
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
                新建案例
              </DialogTrigger>
              <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>新建案例</DialogTitle>
                </DialogHeader>
                {renderWriteState([createMutation])}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void createForm.handleSubmit();
                  }}
                >
                  {renderPortfolioFields(createForm)}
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
        <AdminReadOnlyNotice resource="案例" />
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
            rowKey={(item) => item.id}
            columnPreferenceKey="portfolio"
            tableLabel="案例列表"
            emptyText="暂无案例。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={!!editingCase}
        onOpenChange={(open) => !open && closeEditDialog()}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑案例</DialogTitle>
          </DialogHeader>
          {renderWriteState([editMutation, toggleActiveMutation])}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void editForm.handleSubmit();
            }}
          >
            {editingCase && editDetailQuery.isPending && (
              <p className="text-muted-foreground py-6 text-sm" role="status">
                正在加载完整内容...
              </p>
            )}
            {editingCase && editDetailQuery.isError && (
              <AdminErrorState
                error={editDetailQuery.error}
                onRetry={() => editDetailQuery.refetch()}
                retrying={editDetailQuery.isFetching}
                title="编辑内容加载失败"
                compact
              />
            )}
            {editFormReady && renderPortfolioFields(editForm)}
            {editingCase && editFormReady && (
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">官网显隐</p>
                  <p className="text-muted-foreground text-xs">
                    {editingCase.isActive
                      ? '当前在官网展示中'
                      : '当前不会在官网展示'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    toggleActiveMutation.mutate({
                      id: editingCase.id,
                      isActive: !editingCase.isActive,
                    })
                  }
                  disabled={toggleActiveMutation.isPending}
                  aria-label={editingCase.isActive ? '设为未激活' : '设为激活'}
                  title={editingCase.isActive ? '设为未激活' : '设为激活'}
                >
                  {editingCase.isActive ? '停用' : '激活'}
                </Button>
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

      <DeleteConfirmationDialog
        item={deletingCase}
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
          if (deletingCase) deleteMutation.mutate(deletingCase.id);
        }}
        onCancel={() => {
          setDeletingCase(null);
          setDeleteConfirmText('');
        }}
      />
    </div>
  );
}

export const Route = createFileRoute('/admin/cases')({ component: CasesPage });
