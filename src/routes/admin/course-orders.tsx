import { useState } from 'react';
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
  Ban,
  CheckCircle2,
  Filter,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { ApiError, apiGet, apiPost, type PageResult } from '@/lib/api-client';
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Textarea } from '@/components/ui/textarea';

import {
  AdminCoursePicker,
  AdminUserSearchPicker,
  getAdminFieldError,
} from './-admin-entity-pickers';

type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded';
type OrderActionKind = 'confirm' | 'cancel' | 'refund';

interface CourseOrder {
  id: string;
  orderNo: string;
  userId: string;
  courseId: string;
  amountCents: number;
  status: OrderStatus;
  paymentMethod: string;
  externalTradeNo: string | null;
  accessDays: number;
  createdBy: string;
  confirmedBy: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  refundedBy: string | null;
  refundedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface OrderFilters {
  status: '' | OrderStatus;
  userId: string;
  courseId: string;
}

interface OrderActionInput {
  kind: OrderActionKind;
  orderId: string;
  currentPassword?: string;
  reason?: string;
}

const PAGE_SIZE = 20;

const EMPTY_FILTERS: OrderFilters = {
  status: '',
  userId: '',
  courseId: '',
};

const orderSchema = z.object({
  userId: z.string().trim().min(1, '请输入用户 ID'),
  courseId: z.string().trim().min(1, '请选择课程'),
  amountCents: z.string().trim().regex(/^\d+$/, '金额必须是非负整数分'),
  paymentMethod: z
    .string()
    .trim()
    .min(1, '请输入收款方式')
    .max(100, '收款方式不能超过 100 个字符'),
  externalTradeNo: z.string().trim().max(191, '外部交易号不能超过 191 个字符'),
  accessDays: z
    .string()
    .trim()
    .regex(/^\d+$/, '资格天数必须是正整数')
    .refine((value) => Number(value) > 0, '资格天数必须是正整数'),
});

type OrderFormValues = z.infer<typeof orderSchema>;

const EMPTY_ORDER_FORM: OrderFormValues = {
  userId: '',
  courseId: '',
  amountCents: '',
  paymentMethod: '',
  externalTradeNo: '',
  accessDays: '',
};

function buildOrderQuery(
  filters: OrderFilters,
  page: number,
  pageSize = PAGE_SIZE
) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  return `/api/admin/course-orders?${params}`;
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function formatAmount(amountCents: number) {
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'CNY',
  }).format(amountCents / 100);
}

function statusLabel(status: OrderStatus) {
  return {
    pending: '待确认收款',
    paid: '已收款',
    cancelled: '已取消',
    refunded: '已退款',
  }[status];
}

function statusVariant(status: OrderStatus) {
  if (status === 'pending') return 'secondary' as const;
  if (status === 'paid') return 'default' as const;
  if (status === 'refunded') return 'destructive' as const;
  return 'outline' as const;
}

function qualificationSummary(order: CourseOrder) {
  if (order.status === 'paid') {
    return {
      label: '已产生资格',
      detail: `sourceType=order；sourceId=${order.id}`,
    };
  }
  if (order.status === 'refunded') {
    return {
      label: '对应资格已撤销',
      detail: `sourceType=order；sourceId=${order.id}`,
    };
  }
  return { label: '尚未产生资格', detail: '订单确认收款后才会写入资格' };
}

function actionText(kind: OrderActionKind) {
  return {
    confirm: '确认收款',
    cancel: '取消订单',
    refund: '整单退款',
  }[kind];
}

function MutationFeedback({
  error,
  onRetry,
  onReload,
  retrying,
}: {
  error: unknown;
  onRetry: () => void;
  onReload: () => void;
  retrying: boolean;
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
      title="操作失败"
      compact
    />
  );
}

function CourseOrdersPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('course-orders.write') ?? false;
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] = useState<OrderFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);
  const [createOpen, setCreateOpen] = useState(false);
  const [activeAction, setActiveAction] = useState<{
    kind: OrderActionKind;
    order: CourseOrder;
  } | null>(null);
  const [actionPassword, setActionPassword] = useState('');
  const [actionReason, setActionReason] = useState('');

  const listQuery = useQuery({
    queryKey: ['admin-course-orders', page, filters],
    queryFn: () =>
      apiGet<PageResult<CourseOrder>>(buildOrderQuery(filters, page)),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const createForm = useForm({
    defaultValues: EMPTY_ORDER_FORM,
    validators: { onSubmit: orderSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync({
        userId: value.userId.trim(),
        courseId: value.courseId,
        amountCents: Number(value.amountCents),
        paymentMethod: value.paymentMethod.trim(),
        externalTradeNo: value.externalTradeNo.trim() || undefined,
        accessDays: Number(value.accessDays),
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: (value: {
      userId: string;
      courseId: string;
      amountCents: number;
      paymentMethod: string;
      externalTradeNo?: string;
      accessDays: number;
    }) => apiPost<CourseOrder>('/api/admin/course-orders', value),
    onSuccess: () => {
      toast.success('课程订单已创建，当前状态为 pending');
      setCreateOpen(false);
      createForm.reset();
      queryClient.invalidateQueries({ queryKey: ['admin-course-orders'] });
    },
  });

  const actionMutation = useMutation({
    mutationFn: (input: OrderActionInput) => {
      const base = `/api/admin/course-orders/${encodeURIComponent(input.orderId)}`;
      if (input.kind === 'confirm') {
        return apiPost<CourseOrder>(`${base}/confirm`, {
          currentPassword: input.currentPassword,
        });
      }
      if (input.kind === 'refund') {
        return apiPost<CourseOrder>(`${base}/refund`, {
          currentPassword: input.currentPassword,
          reason: input.reason?.trim() || undefined,
        });
      }
      return apiPost<CourseOrder>(`${base}/cancel`);
    },
    onSuccess: (_data, variables) => {
      toast.success(`${actionText(variables.kind)}已完成`);
      setActiveAction(null);
      setActionPassword('');
      setActionReason('');
      queryClient.invalidateQueries({ queryKey: ['admin-course-orders'] });
      queryClient.invalidateQueries({
        queryKey: ['admin-course-access-grants'],
      });
    },
  });

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters({
      status: draftFilters.status,
      userId: draftFilters.userId.trim(),
      courseId: draftFilters.courseId.trim(),
    });
  }

  function clearFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  }

  function closeCreateDialog() {
    if (createMutation.isPending) return;
    createMutation.reset();
    createForm.reset();
    setCreateOpen(false);
  }

  function openAction(kind: OrderActionKind, order: CourseOrder) {
    actionMutation.reset();
    setActionPassword('');
    setActionReason('');
    setActiveAction({ kind, order });
  }

  function closeActionDialog() {
    if (actionMutation.isPending) return;
    actionMutation.reset();
    setActiveAction(null);
    setActionPassword('');
    setActionReason('');
  }

  function reloadAfterConflict(mutation: { reset: () => void }) {
    mutation.reset();
    void listQuery.refetch();
  }

  function submitAction() {
    if (!activeAction || actionMutation.isPending) return;
    const needsPassword =
      activeAction.kind === 'confirm' || activeAction.kind === 'refund';
    if (needsPassword && !actionPassword) return;
    actionMutation.mutate({
      kind: activeAction.kind,
      orderId: activeAction.order.id,
      currentPassword: needsPassword ? actionPassword : undefined,
      reason: activeAction.kind === 'refund' ? actionReason.trim() : undefined,
    });
  }

  const columns: Column<CourseOrder>[] = [
    {
      id: 'orderNo',
      header: '订单号',
      className: 'min-w-[170px] font-mono text-xs break-all',
      cell: (order) => order.orderNo,
    },
    {
      id: 'target',
      header: '用户 / 课程',
      className: 'min-w-[190px] max-w-[260px]',
      cell: (order) => (
        <div className="space-y-1 text-xs">
          <p className="font-mono break-all">用户：{order.userId}</p>
          <p className="text-muted-foreground font-mono break-all">
            课程：{order.courseId}
          </p>
        </div>
      ),
    },
    {
      id: 'amount',
      header: '金额',
      className: 'whitespace-nowrap',
      cell: (order) => formatAmount(order.amountCents),
    },
    {
      id: 'status',
      header: '状态',
      cell: (order) => (
        <Badge variant={statusVariant(order.status)}>
          {statusLabel(order.status)}
        </Badge>
      ),
    },
    {
      id: 'payment',
      header: '收款信息',
      className: 'min-w-[150px] max-w-[220px]',
      cell: (order) => (
        <div className="space-y-1 text-sm">
          <p>{order.paymentMethod}</p>
          {order.externalTradeNo && (
            <p className="text-muted-foreground font-mono text-xs break-all">
              {order.externalTradeNo}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'qualification',
      header: '课程资格',
      className: 'min-w-[220px] max-w-[280px]',
      cell: (order) => {
        const qualification = qualificationSummary(order);
        return (
          <div className="space-y-1 text-xs">
            <p className="font-medium">{qualification.label}</p>
            <p className="text-muted-foreground font-mono break-all">
              {qualification.detail}
            </p>
            <p className="text-muted-foreground">{order.accessDays} 天</p>
          </div>
        );
      },
    },
    {
      id: 'createdAt',
      header: '创建时间',
      className: 'min-w-[170px] whitespace-nowrap',
      cell: (order) => formatDate(order.createdAt),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[130px]',
      cell: (order) => (
        <div className="flex flex-wrap gap-1">
          {canWrite && order.status === 'pending' && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 sm:size-8"
                onClick={() => openAction('confirm', order)}
                disabled={actionMutation.isPending}
                aria-label={`确认订单 ${order.orderNo} 收款`}
                title="确认收款"
              >
                <CheckCircle2 className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 sm:size-8"
                onClick={() => openAction('cancel', order)}
                disabled={actionMutation.isPending}
                aria-label={`取消订单 ${order.orderNo}`}
                title="取消订单"
              >
                <Ban className="size-4" />
              </Button>
            </>
          )}
          {canWrite && order.status === 'paid' && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 sm:size-8"
              onClick={() => openAction('refund', order)}
              disabled={actionMutation.isPending}
              aria-label={`退款订单 ${order.orderNo}`}
              title="整单退款"
            >
              <RotateCcw className="size-4" />
            </Button>
          )}
          {order.status !== 'pending' && order.status !== 'paid' && (
            <span className="text-muted-foreground text-xs">无操作</span>
          )}
        </div>
      ),
    },
  ];

  const actionNeedsPassword =
    activeAction?.kind === 'confirm' || activeAction?.kind === 'refund';
  const actionDescription = activeAction
    ? {
        confirm:
          '确认后订单进入 paid，并在同一事务中新增一条 sourceType=order、sourceId=订单 ID 的课程访问资格。',
        cancel: '取消只会把 pending 订单置为 cancelled，不会产生课程访问资格。',
        refund:
          '退款只撤销该订单产生的课程访问资格，不影响人工赠送或其他订单资格；此操作需要当前密码。',
      }[activeAction.kind]
    : '';

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title="线下课程订单"
        description="手工创建一人一课订单；创建只产生 pending，确认收款和整单退款分别执行。"
        action={
          canWrite ? (
            <Button
              onClick={() => {
                createMutation.reset();
                setCreateOpen(true);
              }}
              disabled={createMutation.isPending}
            >
              <Plus className="size-4" />
              创建 pending 订单
            </Button>
          ) : undefined
        }
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="线下课程订单" />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">筛选条件</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={applyFilters}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="course-order-status">订单状态</Label>
                <Select
                  value={draftFilters.status || 'all'}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      status: value === 'all' ? '' : (value as OrderStatus),
                    }))
                  }
                >
                  <SelectTrigger id="course-order-status" className="w-full">
                    <SelectValue placeholder="全部状态" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="pending">待确认收款</SelectItem>
                    <SelectItem value="paid">已收款</SelectItem>
                    <SelectItem value="cancelled">已取消</SelectItem>
                    <SelectItem value="refunded">已退款</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="course-order-user">用户 ID</Label>
                <Input
                  id="course-order-user"
                  value={draftFilters.userId}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      userId: event.target.value,
                    }))
                  }
                  placeholder="按用户 ID 筛选"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="course-order-course">课程 ID</Label>
                <Input
                  id="course-order-course"
                  value={draftFilters.courseId}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      courseId: event.target.value,
                    }))
                  }
                  placeholder="按课程 ID 筛选"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">
                <Filter className="size-4" />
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
            rowKey={(order) => order.id}
            columnPreferenceKey="course-orders"
            tableLabel="线下课程订单列表"
            emptyText="当前筛选范围没有线下课程订单。"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateDialog();
          else setCreateOpen(true);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>创建线下课程订单</DialogTitle>
            <DialogDescription>
              只能创建一人一课的 pending 订单；保存不会自动产生课程访问资格。
            </DialogDescription>
          </DialogHeader>
          {createMutation.error && (
            <MutationFeedback
              error={createMutation.error}
              onRetry={() => {
                if (createMutation.variables) {
                  createMutation.mutate(createMutation.variables);
                }
              }}
              onReload={() => {
                createMutation.reset();
                void listQuery.refetch();
              }}
              retrying={createMutation.isPending}
            />
          )}
          <form
            className="space-y-4 py-2"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void createForm.handleSubmit();
            }}
          >
            <createForm.Field name="userId">
              {(field) => (
                <AdminUserSearchPicker
                  id="course-order-create-user"
                  value={String(field.state.value ?? '')}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  error={getAdminFieldError(field)}
                  disabled={createMutation.isPending}
                />
              )}
            </createForm.Field>
            <createForm.Field name="courseId">
              {(field) => (
                <AdminCoursePicker
                  id="course-order-create-course"
                  value={String(field.state.value ?? '')}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  error={getAdminFieldError(field)}
                  disabled={createMutation.isPending}
                  restrictedOnly
                />
              )}
            </createForm.Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <createForm.Field name="amountCents">
                {(field) => (
                  <TextField
                    field={field}
                    label="金额（分）"
                    type="number"
                    placeholder="例如 19900"
                    required
                    disabled={createMutation.isPending}
                  />
                )}
              </createForm.Field>
              <createForm.Field name="accessDays">
                {(field) => (
                  <TextField
                    field={field}
                    label="资格天数"
                    type="number"
                    placeholder="例如 30"
                    required
                    disabled={createMutation.isPending}
                  />
                )}
              </createForm.Field>
            </div>
            <createForm.Field name="paymentMethod">
              {(field) => (
                <TextField
                  field={field}
                  label="收款方式"
                  placeholder="例如 银行转账 / 微信转账"
                  required
                  disabled={createMutation.isPending}
                />
              )}
            </createForm.Field>
            <createForm.Field name="externalTradeNo">
              {(field) => (
                <TextField
                  field={field}
                  label="外部交易号（可选）"
                  placeholder="用于防止重复登记"
                  disabled={createMutation.isPending}
                />
              )}
            </createForm.Field>
            <p className="text-muted-foreground text-xs leading-5">
              后端会校验课程存在、已发布且 accessPolicy 为
              restricted；校验失败时保留本表单内容。
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeCreateDialog}
                disabled={createMutation.isPending}
              >
                取消
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? '提交中' : '创建 pending'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(activeAction)}
        onOpenChange={(open) => {
          if (!open) closeActionDialog();
          else if (activeAction) setActiveAction(activeAction);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {activeAction ? actionText(activeAction.kind) : '订单操作'}
            </DialogTitle>
            <DialogDescription>{actionDescription}</DialogDescription>
          </DialogHeader>
          {actionMutation.error && (
            <MutationFeedback
              error={actionMutation.error}
              onRetry={() => {
                if (actionMutation.variables) {
                  actionMutation.mutate(actionMutation.variables);
                }
              }}
              onReload={() => reloadAfterConflict(actionMutation)}
              retrying={actionMutation.isPending}
            />
          )}
          {activeAction && (
            <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm">
              <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
              <dl className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[88px_1fr]">
                <dt className="text-muted-foreground">订单号</dt>
                <dd className="min-w-0 font-mono text-xs break-all">
                  {activeAction.order.orderNo}
                </dd>
                <dt className="text-muted-foreground">目标用户</dt>
                <dd className="min-w-0 font-mono text-xs break-all">
                  {activeAction.order.userId}
                </dd>
                <dt className="text-muted-foreground">目标课程</dt>
                <dd className="min-w-0 font-mono text-xs break-all">
                  {activeAction.order.courseId}
                </dd>
                <dt className="text-muted-foreground">金额 / 天数</dt>
                <dd>
                  {formatAmount(activeAction.order.amountCents)} /{' '}
                  {activeAction.order.accessDays} 天
                </dd>
                <dt className="text-muted-foreground">当前状态</dt>
                <dd>
                  <Badge variant={statusVariant(activeAction.order.status)}>
                    {statusLabel(activeAction.order.status)}
                  </Badge>
                </dd>
                <dt className="text-muted-foreground">资格影响</dt>
                <dd className="min-w-0 break-words">
                  {qualificationSummary(activeAction.order).detail}
                </dd>
              </dl>
            </div>
          )}
          {actionNeedsPassword && (
            <div className="space-y-2">
              <Label htmlFor="course-order-current-password">当前密码</Label>
              <Input
                id="course-order-current-password"
                type="password"
                value={actionPassword}
                onChange={(event) => setActionPassword(event.target.value)}
                autoComplete="current-password"
                disabled={actionMutation.isPending}
                required
              />
            </div>
          )}
          {activeAction?.kind === 'refund' && (
            <div className="space-y-2">
              <Label htmlFor="course-order-refund-reason">
                退款原因（可选）
              </Label>
              <Textarea
                id="course-order-refund-reason"
                value={actionReason}
                onChange={(event) => setActionReason(event.target.value)}
                placeholder="记录本次整单退款原因"
                rows={3}
                disabled={actionMutation.isPending}
              />
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeActionDialog}
              disabled={actionMutation.isPending}
            >
              取消
            </Button>
            <Button
              variant={
                activeAction?.kind === 'cancel' ? 'default' : 'destructive'
              }
              onClick={submitAction}
              disabled={
                !activeAction ||
                actionMutation.isPending ||
                (Boolean(actionNeedsPassword) && !actionPassword)
              }
            >
              {activeAction?.kind === 'confirm' && (
                <CheckCircle2 className="size-4" />
              )}
              {activeAction?.kind === 'cancel' && <Ban className="size-4" />}
              {activeAction?.kind === 'refund' && (
                <RotateCcw className="size-4" />
              )}
              {actionMutation.isPending
                ? '处理中'
                : actionText(activeAction?.kind || 'cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/course-orders')({
  component: CourseOrdersPage,
});
