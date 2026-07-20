import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Eye, Filter, Mail, MailOpen, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { validateDateRange } from '@/lib/admin-filters';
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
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
  normalizeAdminInquiryDetail,
  normalizeAdminInquiryListItem,
  type AdminInquiryDetail,
  type AdminInquiryListItem,
} from './-inquiry-types';

type ReadFilter = '' | 'true' | 'false';
type DeletedFilter = '' | 'true';

interface InquiryFilters {
  search: string;
  service: string;
  isRead: ReadFilter;
  deleted: DeletedFilter;
  from: string;
  to: string;
}

const EMPTY_FILTERS: InquiryFilters = {
  search: '',
  service: '',
  isRead: '',
  deleted: '',
  from: '',
  to: '',
};

const PAGE_SIZE = 20;

function toIso(value: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : date.toISOString();
}

function buildInquiryQuery(
  filters: InquiryFilters,
  pagination: { page: number; pageSize: number }
) {
  const params = new URLSearchParams({
    page: String(pagination.page),
    pageSize: String(pagination.pageSize),
  });

  const search = filters.search.trim();
  const service = filters.service.trim();
  if (search) params.set('search', search);
  if (service) params.set('service', service);
  if (filters.isRead) params.set('isRead', filters.isRead);
  if (filters.deleted) params.set('deleted', filters.deleted);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);

  return `/api/admin/inquiries?${params}`;
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function notificationLabel(status: AdminInquiryListItem['notificationStatus']) {
  return {
    pending: '待发送',
    sent: '已发送',
    failed: '发送失败',
  }[status];
}

function notificationVariant(
  status: AdminInquiryListItem['notificationStatus']
) {
  if (status === 'failed') return 'destructive' as const;
  if (status === 'sent') return 'secondary' as const;
  return 'outline' as const;
}

function MutationFeedback({
  error,
  onRetry,
  onReload,
  retrying,
  title = '留言操作失败',
}: {
  error: unknown;
  onRetry: () => void;
  onReload: () => void;
  retrying: boolean;
  title?: string;
}) {
  if (!error) return null;
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        message={error.message}
        onReload={onReload}
        retrying={retrying}
        compact
      />
    );
  }
  return (
    <AdminErrorState
      error={error}
      onRetry={onRetry}
      retrying={retrying}
      title={title}
      compact
    />
  );
}

function InquiriesPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('inquiries.write') ?? false;
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] =
    useState<InquiryFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<InquiryFilters>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [selectedInquiry, setSelectedInquiry] =
    useState<AdminInquiryListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminInquiryDetail | null>(
    null
  );
  const [deleteConfirmation, setDeleteConfirmation] = useState('');

  const listQuery = useQuery({
    queryKey: ['admin-inquiries', page, filters],
    queryFn: async () => {
      const result = await apiGet<PageResult<unknown>>(
        buildInquiryQuery(filters, { page, pageSize: PAGE_SIZE })
      );
      return {
        ...result,
        items: result.items
          .map(normalizeAdminInquiryListItem)
          .filter((item) => item.id),
      };
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const detailQuery = useQuery({
    queryKey: ['admin-inquiry', selectedInquiry?.id],
    queryFn: async () =>
      normalizeAdminInquiryDetail(
        await apiGet<unknown>(
          `/api/admin/inquiries/${encodeURIComponent(selectedInquiry!.id)}`
        )
      ),
    enabled: Boolean(selectedInquiry),
    retry: false,
  });

  const readMutation = useMutation({
    mutationFn: (input: { inquiryId: string; isRead: boolean }) =>
      apiPatch<unknown>(
        `/api/admin/inquiries/${encodeURIComponent(input.inquiryId)}`,
        { isRead: input.isRead }
      ),
    onSuccess: (_, input) => {
      toast.success(input.isRead ? '留言已标记为已读' : '留言已标记为未读');
      queryClient.invalidateQueries({ queryKey: ['admin-inquiries'] });
      queryClient.invalidateQueries({
        queryKey: ['admin-inquiry', input.inquiryId],
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (inquiryId: string) =>
      apiDelete<unknown>(
        `/api/admin/inquiries/${encodeURIComponent(inquiryId)}`
      ),
    onSuccess: () => {
      toast.success('留言已软删除');
      setDeleteTarget(null);
      setDeleteConfirmation('');
      setSelectedInquiry(null);
      queryClient.invalidateQueries({ queryKey: ['admin-inquiries'] });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (inquiryId: string) =>
      apiPost<unknown>(
        `/api/admin/inquiries/${encodeURIComponent(inquiryId)}/restore`
      ),
    onSuccess: (_, inquiryId) => {
      toast.success('留言已恢复');
      queryClient.invalidateQueries({ queryKey: ['admin-inquiries'] });
      queryClient.invalidateQueries({ queryKey: ['admin-inquiry', inquiryId] });
    },
  });

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dateRangeError = validateDateRange(
      draftFilters.from,
      draftFilters.to
    );
    if (dateRangeError) {
      setFilterError(dateRangeError);
      return;
    }

    setFilterError(null);
    setPage(1);
    setFilters({
      search: draftFilters.search.trim(),
      service: draftFilters.service.trim(),
      isRead: draftFilters.isRead,
      deleted: draftFilters.deleted,
      from: toIso(draftFilters.from),
      to: toIso(draftFilters.to),
    });
  }

  function clearFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setFilterError(null);
    setPage(1);
  }

  function openDetail(inquiry: AdminInquiryListItem) {
    readMutation.reset();
    deleteMutation.reset();
    restoreMutation.reset();
    setDeleteTarget(null);
    setSelectedInquiry(inquiry);
  }

  function closeDetail() {
    if (
      readMutation.isPending ||
      deleteMutation.isPending ||
      restoreMutation.isPending
    ) {
      return;
    }
    setSelectedInquiry(null);
    setDeleteTarget(null);
    setDeleteConfirmation('');
    readMutation.reset();
    deleteMutation.reset();
    restoreMutation.reset();
  }

  function openDeleteDialog() {
    if (!detailQuery.data || detailQuery.data.deletedAt) return;
    deleteMutation.reset();
    setDeleteConfirmation('');
    setDeleteTarget(detailQuery.data);
  }

  function closeDeleteDialog() {
    if (deleteMutation.isPending) return;
    setDeleteTarget(null);
    setDeleteConfirmation('');
    deleteMutation.reset();
  }

  function reloadQueries() {
    readMutation.reset();
    deleteMutation.reset();
    restoreMutation.reset();
    void listQuery.refetch();
    if (selectedInquiry) void detailQuery.refetch();
  }

  function retryRead() {
    if (readMutation.variables) readMutation.mutate(readMutation.variables);
  }

  function retryDelete() {
    if (deleteMutation.variables)
      deleteMutation.mutate(deleteMutation.variables);
  }

  function retryRestore() {
    if (restoreMutation.variables) {
      restoreMutation.mutate(restoreMutation.variables);
    }
  }

  const columns: Column<AdminInquiryListItem>[] = [
    {
      id: 'createdAt',
      header: '提交时间',
      className: 'min-w-[170px] whitespace-nowrap',
      cell: (inquiry) => formatDate(inquiry.createdAt),
    },
    {
      id: 'contact',
      header: '联系人',
      className: 'min-w-[190px]',
      cell: (inquiry) => (
        <div className="min-w-0">
          <p className="font-medium break-words">
            {inquiry.name || '未填写姓名'}
          </p>
          <p className="text-muted-foreground text-xs break-all">
            {inquiry.email || '未提供邮箱'}
          </p>
          {inquiry.company && (
            <p className="text-muted-foreground text-xs break-words">
              {inquiry.company}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'service',
      header: '咨询服务',
      className: 'min-w-[150px] max-w-[220px]',
      cell: (inquiry) => inquiry.service || '—',
    },
    {
      id: 'messagePreview',
      header: '留言摘要',
      className: 'min-w-[240px] max-w-[380px]',
      cell: (inquiry) => (
        <span
          className="block max-w-[380px] truncate text-sm"
          title={inquiry.messagePreview || undefined}
        >
          {inquiry.messagePreview || '—'}
        </span>
      ),
    },
    {
      id: 'isRead',
      header: '阅读状态',
      cell: (inquiry) => (
        <Badge variant={inquiry.isRead ? 'secondary' : 'default'}>
          {inquiry.isRead ? '已读' : '未读'}
        </Badge>
      ),
    },
    {
      id: 'notificationStatus',
      header: '通知状态',
      cell: (inquiry) => (
        <Badge variant={notificationVariant(inquiry.notificationStatus)}>
          {notificationLabel(inquiry.notificationStatus)}
        </Badge>
      ),
    },
    {
      id: 'deletedAt',
      header: '删除状态',
      cell: (inquiry) =>
        inquiry.deletedAt ? (
          <Badge variant="destructive">已删除</Badge>
        ) : (
          <Badge variant="outline">正常</Badge>
        ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[120px]',
      cell: (inquiry) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-11 sm:size-8"
            onClick={() => openDetail(inquiry)}
            aria-label={`查看留言 ${inquiry.name || inquiry.email}`}
            title="查看留言"
          >
            <Eye />
          </Button>
          {!inquiry.deletedAt && canWrite && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-8"
              onClick={() =>
                readMutation.mutate({
                  inquiryId: inquiry.id,
                  isRead: !inquiry.isRead,
                })
              }
              disabled={readMutation.isPending}
              aria-label={inquiry.isRead ? '标记为未读' : '标记为已读'}
              title={inquiry.isRead ? '标记为未读' : '标记为已读'}
            >
              {inquiry.isRead ? <Mail /> : <MailOpen />}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const detail = detailQuery.data;
  const mutationError =
    readMutation.error ?? restoreMutation.error ?? deleteMutation.error;
  const mutationRetry = readMutation.error
    ? retryRead
    : restoreMutation.error
      ? retryRestore
      : retryDelete;
  const mutationPending =
    readMutation.isPending ||
    restoreMutation.isPending ||
    deleteMutation.isPending;

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard / 官网内容"
        title="商务留言"
        description="查询官网商务留言，查看完整内容，标记阅读状态，并按保留策略软删除或恢复记录。"
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="商务留言" />
      )}

      {mutationError && !selectedInquiry && (
        <MutationFeedback
          error={mutationError}
          onRetry={mutationRetry}
          onReload={reloadQueries}
          retrying={mutationPending}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">筛选条件</CardTitle>
        </CardHeader>
        <CardContent>
          {filterError && (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {filterError}
            </p>
          )}
          <form
            className="flex flex-col gap-4"
            onSubmit={applyFilters}
            aria-label="商务留言筛选"
          >
            <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="inquiry-search">关键词</FieldLabel>
                <Input
                  id="inquiry-search"
                  value={draftFilters.search}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      search: event.target.value,
                    }))
                  }
                  placeholder="姓名、邮箱或公司"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="inquiry-service">服务标识</FieldLabel>
                <Input
                  id="inquiry-service"
                  value={draftFilters.service}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      service: event.target.value,
                    }))
                  }
                  placeholder="按 site-config 服务 ID 筛选"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="inquiry-read-status">阅读状态</FieldLabel>
                <Select
                  value={draftFilters.isRead || 'all'}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      isRead: value === 'all' ? '' : (value as ReadFilter),
                    }))
                  }
                >
                  <SelectTrigger id="inquiry-read-status" className="w-full">
                    <SelectValue placeholder="全部阅读状态" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部阅读状态</SelectItem>
                    <SelectItem value="false">未读</SelectItem>
                    <SelectItem value="true">已读</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="inquiry-deleted-status">
                  记录状态
                </FieldLabel>
                <Select
                  value={draftFilters.deleted || 'active'}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      deleted: value === 'active' ? '' : 'true',
                    }))
                  }
                >
                  <SelectTrigger id="inquiry-deleted-status" className="w-full">
                    <SelectValue placeholder="未删除记录" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">未删除记录</SelectItem>
                    <SelectItem value="deleted">已删除记录</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="inquiry-from">开始时间</FieldLabel>
                <Input
                  id="inquiry-from"
                  type="datetime-local"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      from: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="inquiry-to">结束时间</FieldLabel>
                <Input
                  id="inquiry-to"
                  type="datetime-local"
                  value={draftFilters.to}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      to: event.target.value,
                    }))
                  }
                />
              </Field>
            </FieldGroup>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">
                <Filter data-icon="inline-start" />
                应用筛选
              </Button>
              <Button type="button" variant="outline" onClick={clearFilters}>
                清空
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            total={listQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(inquiry) => inquiry.id}
            columnPreferenceKey="inquiries"
            tableLabel="商务留言列表"
            emptyText={
              filters.deleted
                ? '当前筛选没有已删除留言。'
                : '当前没有商务留言。'
            }
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selectedInquiry)}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>留言详情</DialogTitle>
            <DialogDescription>
              查看原始留言和通知状态；所有变更都会通过后端记录审计。
            </DialogDescription>
          </DialogHeader>

          {mutationError && selectedInquiry && !deleteTarget && (
            <MutationFeedback
              error={mutationError}
              onRetry={mutationRetry}
              onReload={reloadQueries}
              retrying={mutationPending}
            />
          )}

          {detailQuery.isPending && (
            <div className="flex flex-col gap-3" role="status" aria-busy="true">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          )}
          {detailQuery.isError && (
            <AdminErrorState
              error={detailQuery.error}
              onRetry={() => detailQuery.refetch()}
              retrying={detailQuery.isFetching}
              title="加载留言详情失败"
              compact
            />
          )}
          {detailQuery.isSuccess && detail && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={detail.isRead ? 'secondary' : 'default'}>
                  {detail.isRead ? '已读' : '未读'}
                </Badge>
                <Badge variant={notificationVariant(detail.notificationStatus)}>
                  通知：{notificationLabel(detail.notificationStatus)}
                </Badge>
                {detail.deletedAt && (
                  <Badge variant="destructive">已删除</Badge>
                )}
              </div>

              <dl className="grid min-w-0 gap-3 rounded-md border p-4 text-sm sm:grid-cols-[88px_1fr]">
                <dt className="text-muted-foreground">联系人</dt>
                <dd className="min-w-0 break-words">{detail.name || '—'}</dd>
                <dt className="text-muted-foreground">邮箱</dt>
                <dd className="min-w-0 break-all">{detail.email || '—'}</dd>
                <dt className="text-muted-foreground">公司</dt>
                <dd className="min-w-0 break-words">{detail.company || '—'}</dd>
                <dt className="text-muted-foreground">服务</dt>
                <dd className="min-w-0 break-words">{detail.service || '—'}</dd>
                <dt className="text-muted-foreground">预算</dt>
                <dd className="min-w-0 break-words">{detail.budget || '—'}</dd>
                <dt className="text-muted-foreground">提交时间</dt>
                <dd className="min-w-0 break-words">
                  {formatDate(detail.createdAt)}
                </dd>
                <dt className="text-muted-foreground">更新时间</dt>
                <dd className="min-w-0 break-words">
                  {formatDate(detail.updatedAt)}
                </dd>
                {detail.deletedAt && (
                  <>
                    <dt className="text-muted-foreground">删除时间</dt>
                    <dd className="min-w-0 break-words">
                      {formatDate(detail.deletedAt)}
                    </dd>
                    <dt className="text-muted-foreground">清理时间</dt>
                    <dd className="min-w-0 break-words">
                      {formatDate(detail.purgeAfter)}
                    </dd>
                  </>
                )}
                {detail.notificationErrorCode && (
                  <>
                    <dt className="text-muted-foreground">通知错误</dt>
                    <dd className="min-w-0 font-mono text-xs break-all">
                      {detail.notificationErrorCode}
                    </dd>
                  </>
                )}
              </dl>

              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">留言原文</h3>
                <p className="bg-muted/30 min-h-32 rounded-md border p-4 text-sm leading-6 break-words whitespace-pre-wrap">
                  {detail.message || '未填写留言内容'}
                </p>
              </section>
            </div>
          )}

          <DialogFooter className="flex-wrap sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {detail && !detail.deletedAt && canWrite && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      readMutation.mutate({
                        inquiryId: detail.id,
                        isRead: !detail.isRead,
                      })
                    }
                    disabled={mutationPending}
                  >
                    {detail.isRead ? (
                      <Mail data-icon="inline-start" />
                    ) : (
                      <MailOpen data-icon="inline-start" />
                    )}
                    {detail.isRead ? '标记未读' : '标记已读'}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={openDeleteDialog}
                    disabled={mutationPending}
                  >
                    <Trash2 data-icon="inline-start" />
                    软删除
                  </Button>
                </>
              )}
              {detail?.deletedAt && canWrite && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => restoreMutation.mutate(detail.id)}
                  disabled={mutationPending}
                >
                  <RotateCcw data-icon="inline-start" />
                  {restoreMutation.isPending ? '恢复中' : '恢复留言'}
                </Button>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={closeDetail}
              disabled={mutationPending}
            >
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) closeDeleteDialog();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>确认软删除留言</DialogTitle>
            <DialogDescription>
              软删除会让留言从默认列表隐藏，但在保留期限内可以恢复；不会删除审计记录。
            </DialogDescription>
          </DialogHeader>
          {deleteTarget && (
            <div className="bg-destructive/5 border-destructive/30 flex min-w-0 flex-col gap-2 rounded-md border p-3 text-sm">
              <p className="font-medium break-words">
                目标：{deleteTarget.name || deleteTarget.email}
              </p>
              <p className="text-muted-foreground break-all">
                {deleteTarget.email}
              </p>
              <p className="text-muted-foreground leading-5">
                后果：记录会被标记为已删除，默认查询不再展示；超过保留期限后无法恢复。
              </p>
            </div>
          )}
          {deleteMutation.error && (
            <MutationFeedback
              error={deleteMutation.error}
              onRetry={retryDelete}
              onReload={reloadQueries}
              retrying={deleteMutation.isPending}
              title="软删除留言失败"
            />
          )}
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="inquiry-delete-confirmation">
                请输入“删除”确认
              </FieldLabel>
              <Input
                id="inquiry-delete-confirmation"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                disabled={deleteMutation.isPending}
                autoComplete="off"
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeDeleteDialog}
              disabled={deleteMutation.isPending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() =>
                deleteTarget && deleteMutation.mutate(deleteTarget.id)
              }
              disabled={
                deleteMutation.isPending || deleteConfirmation.trim() !== '删除'
              }
            >
              {deleteMutation.isPending ? '删除中' : '确认软删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/inquiries')({
  component: InquiriesPage,
});
