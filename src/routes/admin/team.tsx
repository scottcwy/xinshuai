import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  apiDelete,
  ApiError,
  apiGet,
  apiPatch,
  apiPost,
  fetchAllPages,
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
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

import { MediaAssetField } from './-media-asset-picker';
import type { AdminPortfolioCase } from './-portfolio-types';
import type { AdminTeamMember } from './-team-types';

const PAGE_SIZE = 10;
type IsActiveFilter = 'all' | 'active' | 'inactive';

interface TeamForm {
  name: string;
  role: string;
  location: string;
  experience: string;
  education: string;
  honors: string;
  bio: string;
  experienceItems: string[];
  portraitImageAssetId: string;
  portfolioCaseIds: string[];
  sortOrder: number;
}

const teamSchema = z.object({
  name: z.string().trim().min(1, '姓名不能为空').max(200),
  role: z.string().trim().min(1, '职位不能为空').max(200),
  location: z.string().max(200),
  experience: z.string().max(5000),
  education: z.string().max(5000),
  honors: z.string().max(5000),
  bio: z.string().max(5000),
  experienceItems: z.array(z.string().max(1000)).max(20),
  portraitImageAssetId: z.string().max(128),
  portfolioCaseIds: z.array(z.string().min(1).max(128)).max(20),
  sortOrder: z.number().int().min(0).max(100000),
});

const emptyForm: TeamForm = {
  name: '',
  role: '',
  location: '',
  experience: '',
  education: '',
  honors: '',
  bio: '',
  experienceItems: [],
  portraitImageAssetId: '',
  portfolioCaseIds: [],
  sortOrder: 0,
};

function toFormValue(item: AdminTeamMember): TeamForm {
  return {
    name: item.name,
    role: item.role,
    location: item.location,
    experience: item.experience,
    education: item.education,
    honors: item.honors,
    bio: item.bio,
    experienceItems: item.experienceItems,
    portraitImageAssetId: item.portraitImageAssetId ?? '',
    portfolioCaseIds: item.portfolioCaseIds,
    sortOrder: item.sortOrder,
  };
}

function toRequestValue(value: TeamForm, isActive: boolean) {
  return {
    name: value.name.trim(),
    role: value.role.trim(),
    location: value.location.trim(),
    experience: value.experience.trim(),
    education: value.education.trim(),
    honors: value.honors.trim(),
    bio: value.bio.trim(),
    experienceItems: nonEmptyText(value.experienceItems),
    portraitImageAssetId: value.portraitImageAssetId.trim() || null,
    portfolioCaseIds: [...new Set(value.portfolioCaseIds)],
    sortOrder: Number(value.sortOrder),
    isActive,
  };
}

function withoutIndex<T>(values: T[], index: number) {
  return values.slice(0, index).concat(values.slice(index + 1));
}

function nonEmptyText(values: string[]) {
  return values.reduce<string[]>((result, value) => {
    const trimmed = value.trim();
    if (trimmed) result.push(trimmed);
    return result;
  }, []);
}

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
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);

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
    void queryClient.refetchQueries({ queryKey: ['admin-team'] });
  }

  function invalidateAfterMutation() {
    queryClient.invalidateQueries({ queryKey: ['admin-team'] });
    queryClient.invalidateQueries({ queryKey: ['admin-portfolio-options'] });
  }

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
      if (!editingMember) return;
      await editMutation.mutateAsync({
        id: editingMember.id,
        ...toRequestValue(value, editingMember.isActive),
      });
    },
  });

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
      apiPatch(`/api/admin/team/${encodeURIComponent(body.id)}`, {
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
      }),
    onSuccess: () => {
      toast.success('团队成员已更新');
      setEditingMember(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      apiPatch(`/api/admin/team/${encodeURIComponent(vars.id)}`, {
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
    editForm.reset(toFormValue(item));
    setEditingMember(item);
  }

  function openDelete(item: AdminTeamMember) {
    clearWriteFeedback();
    setDeleteConfirmText('');
    setDeletingMember(item);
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

  function renderTeamFields(form: typeof createForm) {
    const portfolioOptions = portfolioOptionsQuery.data?.items ?? [];
    return (
      <div className="space-y-4 py-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="name">
            {(field) => (
              <TextField
                field={field}
                label="姓名"
                placeholder="输入成员姓名"
              />
            )}
          </form.Field>
          <form.Field name="role">
            {(field) => (
              <TextField
                field={field}
                label="职位"
                placeholder="输入公开职位"
              />
            )}
          </form.Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="location">
            {(field) => (
              <TextField field={field} label="地点" placeholder="可选" />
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
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="experience">
            {(field) => (
              <Field>
                <FieldLabel htmlFor={field.name}>经历</FieldLabel>
                <Textarea
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  rows={4}
                  placeholder="输入主要经历"
                />
              </Field>
            )}
          </form.Field>
          <form.Field name="education">
            {(field) => (
              <Field>
                <FieldLabel htmlFor={field.name}>教育背景</FieldLabel>
                <Textarea
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  rows={4}
                  placeholder="可选"
                />
              </Field>
            )}
          </form.Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="honors">
            {(field) => (
              <Field>
                <FieldLabel htmlFor={field.name}>荣誉</FieldLabel>
                <Textarea
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  rows={4}
                  placeholder="可选"
                />
              </Field>
            )}
          </form.Field>
          <form.Field name="bio">
            {(field) => (
              <Field>
                <FieldLabel htmlFor={field.name}>个人简介</FieldLabel>
                <Textarea
                  id={field.name}
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  rows={4}
                  placeholder="可选"
                />
              </Field>
            )}
          </form.Field>
        </div>
        <form.Field name="portraitImageAssetId">
          {(field) => (
            <MediaAssetField field={field} label="头像图片资产" kind="image" />
          )}
        </form.Field>
        <form.Field name="experienceItems">
          {(field) => {
            const items = field.state.value;
            return (
              <Field>
                <div className="flex items-center justify-between gap-3">
                  <FieldLabel>经历条目</FieldLabel>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (items.length >= 20) return;
                      field.handleChange([...items, '']);
                    }}
                    disabled={items.length >= 20}
                  >
                    <Plus className="size-3.5" />
                    添加条目
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">
                  最多 20 条，每条为纯文本。
                </p>
                <div className="space-y-2">
                  {items.length === 0 && (
                    <p className="text-muted-foreground rounded-md border border-dashed p-3 text-sm">
                      暂无经历条目
                    </p>
                  )}
                  {items.map((item, itemIndex) => (
                    <div key={itemIndex} className="flex items-center gap-2">
                      <Input
                        value={item}
                        onChange={(event) =>
                          field.handleChange(
                            items.map((current, index) =>
                              index === itemIndex ? event.target.value : current
                            )
                          )
                        }
                        placeholder={`经历条目 ${itemIndex + 1}`}
                        aria-label={`经历条目 ${itemIndex + 1}`}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() =>
                          field.handleChange(withoutIndex(items, itemIndex))
                        }
                        aria-label={`删除经历条目 ${itemIndex + 1}`}
                        title="删除经历条目"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              </Field>
            );
          }}
        </form.Field>
        <form.Field name="portfolioCaseIds">
          {(field) => {
            const selectedIds = field.state.value;
            return (
              <Field>
                <FieldLabel>关联案例</FieldLabel>
                <p className="text-muted-foreground text-xs">
                  只能选择未删除案例，最多 20 个；保存时会按选择顺序写入。
                </p>
                {portfolioOptionsQuery.isError && (
                  <AdminErrorState
                    error={portfolioOptionsQuery.error}
                    onRetry={() => portfolioOptionsQuery.refetch()}
                    retrying={portfolioOptionsQuery.isFetching}
                    compact
                  />
                )}
                {portfolioOptionsQuery.isPending && (
                  <div className="space-y-2" role="status" aria-busy="true">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                    <span className="sr-only">正在加载案例候选</span>
                  </div>
                )}
                {!portfolioOptionsQuery.isPending &&
                  !portfolioOptionsQuery.isError && (
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                      {portfolioOptions.length === 0 ? (
                        <p className="text-muted-foreground text-sm">
                          暂无可关联案例
                        </p>
                      ) : (
                        portfolioOptions.map((portfolioCase) => (
                          <label
                            key={portfolioCase.id}
                            className="hover:bg-muted flex min-w-0 items-start gap-3 rounded-md p-2"
                          >
                            <Checkbox
                              checked={selectedIds.includes(portfolioCase.id)}
                              disabled={
                                !selectedIds.includes(portfolioCase.id) &&
                                selectedIds.length >= 20
                              }
                              onCheckedChange={(checked) => {
                                if (checked === true) {
                                  field.handleChange(
                                    selectedIds.includes(portfolioCase.id)
                                      ? selectedIds
                                      : [...selectedIds, portfolioCase.id]
                                  );
                                } else {
                                  const selectedIndex = selectedIds.indexOf(
                                    portfolioCase.id
                                  );
                                  if (selectedIndex >= 0) {
                                    field.handleChange(
                                      withoutIndex(selectedIds, selectedIndex)
                                    );
                                  }
                                }
                              }}
                              aria-label={`关联案例 ${portfolioCase.title}`}
                            />
                            <span className="min-w-0 text-sm break-words">
                              {portfolioCase.title}
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  )}
              </Field>
            );
          }}
        </form.Field>
      </div>
    );
  }

  function renderWriteState(mutation: {
    error: Error | null;
    isPending: boolean;
  }) {
    return (
      <>
        {mutation.error === writeConflict && writeConflict && (
          <AdminConflictState
            message={writeConflict.message}
            onReload={reloadAfterWriteConflict}
            retrying={listQuery.isFetching}
            compact
          />
        )}
        {mutation.error === writeError && writeError && (
          <AdminErrorState
            error={writeError}
            onRetry={retryLastWrite}
            retrying={mutation.isPending}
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
        eyebrow="内部 Dashboard"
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
                {renderWriteState(createMutation)}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void createForm.handleSubmit();
                  }}
                >
                  {renderTeamFields(createForm)}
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
        onOpenChange={(open) => !open && setEditingMember(null)}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑团队成员</DialogTitle>
          </DialogHeader>
          {renderWriteState(editMutation)}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void editForm.handleSubmit();
            }}
          >
            {renderTeamFields(editForm)}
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
                  disabled={toggleActiveMutation.isPending}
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
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingMember(null)}
              >
                取消
              </Button>
              <Button
                type="submit"
                disabled={editMutation.isPending || associationUnavailable}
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

function DeleteConfirmationDialog({
  member,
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
  member: AdminTeamMember | null;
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
    if (member && inputRef.current) inputRef.current.focus();
  }, [member]);

  if (!member) return null;

  const expectedText = member.name;
  const canConfirm = confirmText === expectedText && !pending;

  return (
    <Dialog
      open={!!member}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除团队成员</DialogTitle>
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
            <dt className="text-muted-foreground">目标成员</dt>
            <dd className="min-w-0 font-medium break-words">{member.name}</dd>
            <dt className="text-muted-foreground">操作后果</dt>
            <dd className="min-w-0 break-words">
              该成员将被软删除，不再出现在管理列表和官网中；如果仍关联案例，后端会拒绝删除。
            </dd>
          </dl>
        </div>
        <div className="space-y-1.5 py-2">
          <label className="text-sm font-medium" htmlFor="delete-team-confirm">
            请输入成员姓名 <strong>{expectedText}</strong> 确认删除：
          </label>
          <Input
            ref={inputRef}
            id="delete-team-confirm"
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

export const Route = createFileRoute('/admin/team')({ component: TeamPage });
