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
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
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
  reconcileActiveListCaches,
  resolveDetailValidationBlock,
  shouldHydrateEditForm,
} from './-admin-edit-state';
import type { AdminPortfolioCase } from './-portfolio-types';
import { DeleteConfirmationDialog } from './-team-delete-dialog';
import { renderTeamFields } from './-team-form-fields';
import {
  emptyForm,
  PAGE_SIZE,
  teamSchema,
  toFormValue,
  toRequestValue,
  type IsActiveFilter,
} from './-team-shared';
import { parseAdminTeamMember, type AdminTeamMember } from './-team-types';

function TeamPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('site-content.write') ?? false;
  const [page, setPage] = useState(1);
  const [isActiveFilter, setIsActiveFilter] = useState<IsActiveFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<AdminTeamMember | null>(
    null
  );
  const [deletingMember, setDeletingMember] = useState<AdminTeamMember | null>(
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
    reloadKeys: [['admin-team']],
    invalidateKeys: [['admin-team'], ['admin-portfolio-options']],
  });

  useEffect(() => {
    setPage(1);
  }, [isActiveFilter]);

  const listQuery = useQuery({
    queryKey: ['admin-team', page, isActiveFilter],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (isActiveFilter === 'active') params.set('isActive', 'true');
      if (isActiveFilter === 'inactive') params.set('isActive', 'false');
      return apiGet<PageResult<AdminTeamMember>>(`/api/admin/team?${params}`);
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const editDetailQuery = useQuery({
    queryKey: ['admin-team-detail', editingMember?.id],
    queryFn: () =>
      apiGet<unknown>(
        `/api/admin/team/${encodeURIComponent(editingMember!.id)}`
      ).then(parseAdminTeamMember),
    enabled: Boolean(editingMember),
    retry: false,
  });

  const editReady = isEditDetailReady({
    editingId: editingMember?.id,
    detailId: editDetailQuery.data?.id,
    error: editDetailQuery.error,
    validationBlockedId,
  });
  const editFormReady = isEditFormReady({
    detailReady: editReady,
    editingId: editingMember?.id,
    hydratedId: hydratedEditId,
  });

  useEffect(() => {
    setValidationBlockedId((blockedId) =>
      resolveDetailValidationBlock({
        blockedId,
        editingId: editingMember?.id,
        detailId: editDetailQuery.data?.id,
        error: editDetailQuery.error,
        isSuccess: editDetailQuery.isSuccess,
      })
    );
  }, [
    editDetailQuery.data?.id,
    editDetailQuery.error,
    editDetailQuery.isSuccess,
    editingMember?.id,
  ]);

  // The portfolio selector reads the frozen endpoint with site-content.read.
  const portfolioOptionsQuery = useQuery({
    queryKey: ['admin-portfolio-options'],
    queryFn: () =>
      fetchAllPages(
        (optionPage, pageSize) =>
          apiGet<PageResult<AdminPortfolioCase>>(
            pageQuery('/api/admin/portfolio', {
              page: optionPage,
              pageSize,
            })
          ),
        100
      ),
    enabled: createOpen || Boolean(editingMember),
    retry: false,
  });

  const createForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: teamSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync(toRequestValue(value, false));
    },
  });

  const editForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: teamSchema },
    onSubmit: async ({ value }) => {
      if (!editFormReady) return;
      if (!editingMember) return;
      await editMutation.mutateAsync({
        id: editingMember.id,
        ...toRequestValue(value, editingMember.isActive),
      });
    },
  });

  useEffect(() => {
    if (!editingMember || !editReady || !editDetailQuery.data) return;
    if (
      !shouldHydrateEditForm({
        editingId: editingMember.id,
        detailId: editDetailQuery.data.id,
        hydratedId: hydratedEditId,
        isDirty: editForm.state.isDirty,
      })
    ) {
      return;
    }
    setEditingMember(editDetailQuery.data);
    editForm.reset(toFormValue(editDetailQuery.data));
    setHydratedEditId(editDetailQuery.data.id);
  }, [
    editDetailQuery.data,
    editForm,
    editReady,
    editingMember?.id,
    hydratedEditId,
  ]);

  function handleMutationError(error: Error, id: string) {
    handleWriteError(error);
    if (canRetryAdminMutation(error)) return;
    setHydratedEditId(null);
    setEditingMember(null);
    void queryClient.invalidateQueries({
      queryKey: ['admin-team-detail', id],
    });
    invalidateAfterMutation();
  }

  const createMutation = useMutation({
    mutationFn: (body: ReturnType<typeof toRequestValue>) =>
      apiPost('/api/admin/team', body),
    onSuccess: () => {
      toast.success('团队成员已创建');
      setCreateOpen(false);
      createForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const editMutation = useMutation({
    mutationFn: (body: ReturnType<typeof toRequestValue> & { id: string }) =>
      apiPatch<unknown>(`/api/admin/team/${encodeURIComponent(body.id)}`, {
        name: body.name,
        role: body.role,
        location: body.location,
        experience: body.experience,
        education: body.education,
        honors: body.honors,
        bio: body.bio,
        experienceItems: body.experienceItems,
        portraitImageAssetId: body.portraitImageAssetId,
        portfolioCaseIds: body.portfolioCaseIds,
        sortOrder: body.sortOrder,
      }).then((response) =>
        parseAdminMutationResponse(response, parseAdminTeamMember)
      ),
    onSuccess: (updated: AdminTeamMember) => {
      queryClient.setQueryData(['admin-team-detail', updated.id], updated);
      toast.success('团队成员已更新');
      setHydratedEditId(null);
      setEditingMember(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, body) => handleMutationError(error, body.id),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      apiPatch<unknown>(`/api/admin/team/${encodeURIComponent(vars.id)}`, {
        isActive: vars.isActive,
      }).then((response) =>
        parseAdminMutationResponse(response, parseAdminTeamMember)
      ),
    onSuccess: (updated: AdminTeamMember) => {
      setEditingMember((current) =>
        current?.id === updated.id ? updated : current
      );
      reconcileActiveListCaches(
        queryClient,
        ['admin-team'],
        updated,
        !updated.isActive
      );
      queryClient.setQueryData(['admin-team-detail', updated.id], updated);
      toast.success(updated.isActive ? '团队成员已启用' : '团队成员已停用');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: (error, vars) => handleMutationError(error, vars.id),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiDelete(`/api/admin/team/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success('团队成员已删除');
      setDeletingMember(null);
      setDeleteConfirmText('');
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  function openEdit(item: AdminTeamMember) {
    clearWriteFeedback();
    editMutation.reset();
    setHydratedEditId(null);
    editForm.reset(emptyForm);
    setEditingMember(item);
  }

  function closeEditDialog() {
    if (editMutation.isPending || toggleActiveMutation.isPending) return;
    editMutation.reset();
    setHydratedEditId(null);
    editForm.reset(emptyForm);
    setEditingMember(null);
  }

  function openDelete(item: AdminTeamMember) {
    clearWriteFeedback();
    setDeleteConfirmText('');
    setDeletingMember(item);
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

  const hasOpenWriteDialog =
    createOpen || Boolean(editingMember || deletingMember);
  const allMutationsPending =
    createMutation.isPending ||
    editMutation.isPending ||
    toggleActiveMutation.isPending ||
    deleteMutation.isPending;
  const associationUnavailable =
    portfolioOptionsQuery.isPending || portfolioOptionsQuery.isError;

  const columns: Column<AdminTeamMember>[] = [
    {
      id: 'name',
      header: '成员',
      cell: (item) => (
        <div className="max-w-[280px] min-w-[160px]">
          <p className="font-medium break-words">{item.name}</p>
          <p className="text-muted-foreground mt-1 text-xs break-words">
            {item.role} · {item.location || '未填写地点'}
          </p>
        </div>
      ),
    },
    {
      id: 'experience',
      header: '履历',
      className: 'min-w-[180px] max-w-[300px]',
      cell: (item) => (
        <div className="space-y-1 text-sm">
          <p className="line-clamp-2 break-words">{item.experience || '—'}</p>
          {item.experienceItems.length > 0 && (
            <p className="text-muted-foreground text-xs">
              {item.experienceItems.length} 条经历条目
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'portfolioCaseIds',
      header: '关联案例',
      cell: (item) =>
        item.portfolioCaseIds.length > 0 ? item.portfolioCaseIds.length : '—',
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
              aria-label={`编辑 ${item.name}`}
              title={`编辑 ${item.name}`}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-7"
              onClick={() => openDelete(item)}
              aria-label={`删除 ${item.name}`}
              title={`删除 ${item.name}`}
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
        title="团队管理"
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
                新建成员
              </DialogTrigger>
              <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>新建团队成员</DialogTitle>
                </DialogHeader>
                {renderWriteState([createMutation])}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void createForm.handleSubmit();
                  }}
                >
                  {renderTeamFields(createForm, portfolioOptionsQuery)}
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      disabled={
                        createMutation.isPending || associationUnavailable
                      }
                    >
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
        <AdminReadOnlyNotice resource="团队成员" />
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
            columnPreferenceKey="team"
            tableLabel="团队成员列表"
            emptyText="暂无团队成员。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={!!editingMember}
        onOpenChange={(open) => !open && closeEditDialog()}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑团队成员</DialogTitle>
          </DialogHeader>
          {renderWriteState([editMutation, toggleActiveMutation])}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void editForm.handleSubmit();
            }}
          >
            {editingMember && editDetailQuery.isPending && (
              <p className="text-muted-foreground py-6 text-sm" role="status">
                正在加载完整内容...
              </p>
            )}
            {editingMember && editDetailQuery.isError && (
              <AdminErrorState
                error={editDetailQuery.error}
                onRetry={() => editDetailQuery.refetch()}
                retrying={editDetailQuery.isFetching}
                title="编辑内容加载失败"
                compact
              />
            )}
            {editFormReady && renderTeamFields(editForm, portfolioOptionsQuery)}
            {editingMember && (
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">官网显隐</p>
                  <p className="text-muted-foreground text-xs">
                    {editingMember.isActive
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
                      id: editingMember.id,
                      isActive: !editingMember.isActive,
                    })
                  }
                  disabled={toggleActiveMutation.isPending || !editFormReady}
                  aria-label={
                    editingMember.isActive ? '设为未激活' : '设为激活'
                  }
                  title={editingMember.isActive ? '设为未激活' : '设为激活'}
                >
                  {editingMember.isActive ? '停用' : '激活'}
                </Button>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeEditDialog}>
                取消
              </Button>
              <Button
                type="submit"
                disabled={
                  editMutation.isPending ||
                  associationUnavailable ||
                  !editFormReady
                }
              >
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DeleteConfirmationDialog
        member={deletingMember}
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
          if (deletingMember) deleteMutation.mutate(deletingMember.id);
        }}
        onCancel={() => {
          setDeletingMember(null);
          setDeleteConfirmText('');
        }}
      />
    </div>
  );
}

export const Route = createFileRoute('/admin/team')({ component: TeamPage });
