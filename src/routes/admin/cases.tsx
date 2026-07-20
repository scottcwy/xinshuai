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
import { Textarea } from '@/components/ui/textarea';

import { MediaAssetField } from './-media-asset-picker';
import type { AdminPortfolioCase } from './-portfolio-types';

const PAGE_SIZE = 10;
const CATEGORIES = ['AI 工作流', '商业影像', 'AIGC 培训'] as const;
type PortfolioCategory = (typeof CATEGORIES)[number];
type IsActiveFilter = 'all' | 'active' | 'inactive';

interface PortfolioFormSection {
  title: string;
  body: string;
  items: string[];
}

interface PortfolioForm {
  category: PortfolioCategory;
  classification: string;
  title: string;
  client: string;
  completedMonth: string;
  lead: string;
  coverImageAssetId: string;
  videoAssetId: string;
  overview: string;
  sections: PortfolioFormSection[];
  sortOrder: number;
}

const portfolioSchema = z.object({
  category: z.enum(CATEGORIES),
  classification: z.string().trim().min(1, '项目分类不能为空').max(100),
  title: z.string().trim().min(1, '案例标题不能为空').max(200),
  client: z.string().max(200),
  completedMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, '请输入 YYYY-MM'),
  lead: z.string().max(200),
  coverImageAssetId: z.string().max(128),
  videoAssetId: z.string().max(128),
  overview: z.string().max(5000),
  sections: z
    .array(
      z.object({
        title: z.string().trim().min(1, '区块标题不能为空').max(200),
        body: z.string().max(5000),
        items: z.array(z.string().max(1000)).max(20),
      })
    )
    .max(20),
  sortOrder: z.number().int().min(0).max(100000),
});

const emptyForm: PortfolioForm = {
  category: CATEGORIES[0],
  classification: '',
  title: '',
  client: '',
  completedMonth: '',
  lead: '',
  coverImageAssetId: '',
  videoAssetId: '',
  overview: '',
  sections: [],
  sortOrder: 0,
};

function toFormValue(item: AdminPortfolioCase): PortfolioForm {
  return {
    category: item.category as PortfolioCategory,
    classification: item.classification,
    title: item.title,
    client: item.client,
    completedMonth: item.completedMonth,
    lead: item.lead,
    coverImageAssetId: item.coverImageAssetId ?? '',
    videoAssetId: item.videoAssetId ?? '',
    overview: item.overview,
    sections: item.sections.map((section) => ({
      title: section.title,
      body: section.body ?? '',
      items: section.items ?? [],
    })),
    sortOrder: item.sortOrder,
  };
}

function toRequestValue(value: PortfolioForm, isActive: boolean) {
  return {
    category: value.category,
    classification: value.classification.trim(),
    title: value.title.trim(),
    client: value.client.trim(),
    completedMonth: value.completedMonth.trim(),
    lead: value.lead.trim(),
    coverImageAssetId: value.coverImageAssetId.trim() || null,
    videoAssetId: value.videoAssetId.trim() || null,
    overview: value.overview.trim(),
    sections: value.sections.map((section) => ({
      title: section.title.trim(),
      ...(section.body.trim() ? { body: section.body.trim() } : {}),
      ...(section.items.length > 0
        ? { items: nonEmptyText(section.items) }
        : {}),
    })),
    sortOrder: Number(value.sortOrder),
    isActive,
  };
}

function sectionWithDefaults(section?: Partial<PortfolioFormSection>) {
  return {
    title: section?.title ?? '',
    body: section?.body ?? '',
    items: section?.items ?? [],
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
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);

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
    void queryClient.refetchQueries({ queryKey: ['admin-portfolio'] });
  }

  function invalidateAfterMutation() {
    queryClient.invalidateQueries({ queryKey: ['admin-portfolio'] });
  }

  const createForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: portfolioSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync(toRequestValue(value, false));
    },
  });

  const editForm = useForm({
    defaultValues: emptyForm,
    validators: { onSubmit: portfolioSchema },
    onSubmit: async ({ value }) => {
      if (!editingCase) return;
      await editMutation.mutateAsync({
        id: editingCase.id,
        ...toRequestValue(value, editingCase.isActive),
      });
    },
  });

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
    onError: handleWriteError,
  });

  const editMutation = useMutation({
    mutationFn: (body: ReturnType<typeof toRequestValue> & { id: string }) =>
      apiPatch(`/api/admin/portfolio/${encodeURIComponent(body.id)}`, {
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
      }),
    onSuccess: () => {
      toast.success('案例已更新');
      setEditingCase(null);
      editForm.reset();
      clearWriteFeedback();
      invalidateAfterMutation();
    },
    onError: handleWriteError,
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (vars: { id: string; isActive: boolean }) =>
      apiPatch(`/api/admin/portfolio/${encodeURIComponent(vars.id)}`, {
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
    editForm.reset(toFormValue(item));
    setEditingCase(item);
  }

  function openDelete(item: AdminPortfolioCase) {
    clearWriteFeedback();
    setDeleteConfirmText('');
    setDeletingCase(item);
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

  function renderPortfolioFields(form: typeof createForm) {
    return (
      <div className="space-y-4 py-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="category">
            {(field) => (
              <Field>
                <FieldLabel htmlFor={field.name}>类别</FieldLabel>
                <Select
                  value={field.state.value}
                  onValueChange={(value) =>
                    field.handleChange(value as PortfolioCategory)
                  }
                >
                  <SelectTrigger id={field.name} className="w-full">
                    <SelectValue placeholder="选择类别" />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((category) => (
                      <SelectItem key={category} value={category}>
                        {category}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </form.Field>
          <form.Field name="classification">
            {(field) => (
              <TextField
                field={field}
                label="项目分类"
                placeholder="如：企业品牌案例"
              />
            )}
          </form.Field>
        </div>
        <form.Field name="title">
          {(field) => (
            <TextField
              field={field}
              label="案例标题"
              placeholder="输入案例标题"
            />
          )}
        </form.Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="client">
            {(field) => (
              <TextField field={field} label="客户" placeholder="可选" />
            )}
          </form.Field>
          <form.Field name="completedMonth">
            {(field) => (
              <TextField
                field={field}
                label="完成月份"
                type="month"
                placeholder="YYYY-MM"
              />
            )}
          </form.Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <form.Field name="lead">
            {(field) => (
              <TextField field={field} label="负责人" placeholder="可选" />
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
          <form.Field name="coverImageAssetId">
            {(field) => (
              <MediaAssetField
                field={field}
                label="封面图片资产"
                kind="image"
              />
            )}
          </form.Field>
          <form.Field name="videoAssetId">
            {(field) => (
              <MediaAssetField field={field} label="视频资产" kind="video" />
            )}
          </form.Field>
        </div>
        <form.Field name="overview">
          {(field) => (
            <Field>
              <FieldLabel htmlFor={field.name}>案例概述</FieldLabel>
              <Textarea
                id={field.name}
                name={field.name}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                rows={4}
                placeholder="输入公开案例概述"
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="sections">
          {(field) => {
            const sections = field.state.value;
            return (
              <Field>
                <div className="flex items-center justify-between gap-3">
                  <FieldLabel>内容区块</FieldLabel>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (sections.length >= 20) return;
                      field.handleChange([...sections, sectionWithDefaults()]);
                    }}
                    disabled={sections.length >= 20}
                  >
                    <Plus className="size-3.5" />
                    添加区块
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">
                  固定 JSON 结构，最多 20 个区块；每个区块最多 20 条条目。
                </p>
                <div className="space-y-3">
                  {sections.length === 0 && (
                    <p className="text-muted-foreground rounded-md border border-dashed p-3 text-sm">
                      暂无内容区块
                    </p>
                  )}
                  {sections.map((section, sectionIndex) => (
                    <div
                      key={sectionIndex}
                      className="space-y-3 rounded-md border p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-medium">
                          区块 {sectionIndex + 1}
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          onClick={() =>
                            field.handleChange(
                              withoutIndex(sections, sectionIndex)
                            )
                          }
                          aria-label={`删除区块 ${sectionIndex + 1}`}
                          title={`删除区块 ${sectionIndex + 1}`}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                      <Input
                        value={section.title}
                        onChange={(event) =>
                          field.handleChange(
                            sections.map((current, index) =>
                              index === sectionIndex
                                ? { ...current, title: event.target.value }
                                : current
                            )
                          )
                        }
                        placeholder="区块标题"
                        aria-label={`区块 ${sectionIndex + 1} 标题`}
                      />
                      <Textarea
                        value={section.body}
                        onChange={(event) =>
                          field.handleChange(
                            sections.map((current, index) =>
                              index === sectionIndex
                                ? { ...current, body: event.target.value }
                                : current
                            )
                          )
                        }
                        rows={3}
                        placeholder="区块正文，可选"
                        aria-label={`区块 ${sectionIndex + 1} 正文`}
                      />
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-muted-foreground text-xs">
                            条目
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              if (section.items.length >= 20) return;
                              field.handleChange(
                                sections.map((current, index) =>
                                  index === sectionIndex
                                    ? {
                                        ...current,
                                        items: [...current.items, ''],
                                      }
                                    : current
                                )
                              );
                            }}
                            disabled={section.items.length >= 20}
                          >
                            <Plus className="size-3" />
                            添加条目
                          </Button>
                        </div>
                        {section.items.map((item, itemIndex) => (
                          <div
                            key={itemIndex}
                            className="flex items-center gap-2"
                          >
                            <Input
                              value={item}
                              onChange={(event) =>
                                field.handleChange(
                                  sections.map((current, index) =>
                                    index === sectionIndex
                                      ? {
                                          ...current,
                                          items: current.items.map(
                                            (entry, entryIndex) =>
                                              entryIndex === itemIndex
                                                ? event.target.value
                                                : entry
                                          ),
                                        }
                                      : current
                                  )
                                )
                              }
                              placeholder={`条目 ${itemIndex + 1}`}
                              aria-label={`区块 ${sectionIndex + 1} 条目 ${itemIndex + 1}`}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              onClick={() =>
                                field.handleChange(
                                  sections.map((current, index) =>
                                    index === sectionIndex
                                      ? {
                                          ...current,
                                          items: withoutIndex(
                                            current.items,
                                            itemIndex
                                          ),
                                        }
                                      : current
                                  )
                                )
                              }
                              aria-label={`删除区块 ${sectionIndex + 1} 条目 ${itemIndex + 1}`}
                              title="删除条目"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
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
                {renderWriteState(createMutation)}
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
        onOpenChange={(open) => !open && setEditingCase(null)}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑案例</DialogTitle>
          </DialogHeader>
          {renderWriteState(editMutation)}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void editForm.handleSubmit();
            }}
          >
            {renderPortfolioFields(editForm)}
            {editingCase && (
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
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingCase(null)}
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

function DeleteConfirmationDialog({
  item,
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
  item: AdminPortfolioCase | null;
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
    if (item && inputRef.current) inputRef.current.focus();
  }, [item]);

  if (!item) return null;

  const expectedText = item.title;
  const canConfirm = confirmText === expectedText && !pending;

  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除案例</DialogTitle>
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
            <dt className="text-muted-foreground">目标案例</dt>
            <dd className="min-w-0 font-medium break-words">{item.title}</dd>
            <dt className="text-muted-foreground">操作后果</dt>
            <dd className="min-w-0 break-words">
              该案例将被软删除，不再出现在管理列表和官网中；如果仍被团队成员引用，后端会拒绝删除。
            </dd>
          </dl>
        </div>
        <div className="space-y-1.5 py-2">
          <label
            className="text-sm font-medium"
            htmlFor="delete-portfolio-confirm"
          >
            请输入案例标题 <strong>{expectedText}</strong> 确认删除：
          </label>
          <Input
            ref={inputRef}
            id="delete-portfolio-confirm"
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

export const Route = createFileRoute('/admin/cases')({ component: CasesPage });
