import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Download, Filter } from 'lucide-react';
import { toast } from 'sonner';

import { validateDateRange } from '@/lib/admin-filters';
import { apiDownload, apiGet, type PageResult } from '@/lib/api-client';
import {
  AdminErrorState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { DataTable, type Column } from '@/components/data-table';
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

interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface AuditFilters {
  action: string;
  resourceType: string;
  resourceId: string;
  actorId: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: AuditFilters = {
  action: '',
  resourceType: '',
  resourceId: '',
  actorId: '',
  from: '',
  to: '',
};

const PAGE_SIZE = 20;

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'alert.resolve': '解决系统告警',
  'assignment.create': '新建作业',
  'assignment.delete': '删除作业',
  'assignment.publish': '发布作业',
  'assignment.update': '更新作业',
  'assignment.version.restore': '恢复作业版本',
  'audit.export': '导出审计记录',
  'brand.created': '新增品牌',
  'brand.updated': '更新品牌',
  'brand.deleted': '删除品牌',
  'course.publish': '发布课程',
  'course_order.create': '创建课程订单',
  'course_order.confirm': '确认课程订单',
  'course_order.cancel': '取消课程订单',
  'course_order.refund': '办理课程订单退款',
  'course_access_grant.create': '发放课程资格',
  'course_access_grant.revoke': '收回课程资格',
  'email_change.requested': '发起邮箱变更',
  'email_change.completed': '完成邮箱变更',
  'inquiry.read_state_changed': '更新留言阅读状态',
  'inquiry.deleted': '删除留言',
  'inquiry.restored': '恢复留言',
  'lesson.assignments.update': '更新小节作业安排',
  'media.asset_title_updated': '修改媒体标题',
  'media.asset_deleted': '删除媒体素材',
  'media.job_retried': '重试媒体处理',
  'portfolio.created': '新增案例',
  'portfolio.updated': '更新案例',
  'portfolio.deleted': '删除案例',
  'profile.update': '更新个人资料',
  'role.created': '新增角色',
  'role.deleted': '删除角色',
  'role.permissions_changed': '更新角色权限',
  'role.updated': '更新角色',
  'site_content.draft_update': '保存官网草稿',
  'site_content.publish': '发布官网内容',
  'site_content.rollback': '回滚官网版本',
  'social_account.created': '新增社交账号',
  'social_account.updated': '更新社交账号',
  'social_account.deleted': '删除社交账号',
  'submission.create': '提交作业',
  'submission.review': '批改作业',
  'submission.review.invalidate': '撤回批改',
  'team_member.created': '新增团队成员',
  'team_member.updated': '更新团队成员',
  'team_member.deleted': '删除团队成员',
  'user.status_changed': '更新用户状态',
  'user.roles_changed': '更新用户角色',
};

const AUDIT_RESOURCE_LABELS: Record<string, string> = {
  assignment: '作业',
  audit_log: '审计记录',
  brand: '品牌',
  course: '课程',
  course_access_grant: '课程资格',
  course_order: '课程订单',
  inquiry: '留言',
  lesson: '小节',
  media_asset: '媒体素材',
  media_job: '媒体处理任务',
  portfolio_case: '案例',
  role: '角色',
  site_content: '官网内容',
  social_account: '社交账号',
  submission: '作业提交',
  submission_review: '批改记录',
  system_alert: '系统告警',
  team_member: '团队成员',
  user: '用户',
};

const AUDIT_ACTION_FILTERS = [
  { value: 'all', label: '全部操作' },
  ...Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => ({
    value,
    label,
  })),
];

const AUDIT_RESOURCE_FILTERS = [
  { value: 'all', label: '全部对象' },
  ...Object.entries(AUDIT_RESOURCE_LABELS).map(([value, label]) => ({
    value,
    label,
  })),
];

function toIso(value: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : date.toISOString();
}

export function buildAuditQuery(
  filters: AuditFilters,
  pagination?: { page: number; pageSize: number },
  endpoint = '/api/admin/audit-logs'
) {
  const params = new URLSearchParams();
  if (pagination) {
    params.set('page', String(pagination.page));
    params.set('pageSize', String(pagination.pageSize));
  }

  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }

  return `${endpoint}?${params}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? '时间暂不可用'
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function actionLabel(action: string) {
  return AUDIT_ACTION_LABELS[action] || '其他管理操作';
}

function resourceLabel(resourceType: string) {
  return AUDIT_RESOURCE_LABELS[resourceType] || '其他对象';
}

function formatFilterSummary(filters: AuditFilters) {
  const labels: Record<keyof AuditFilters, string> = {
    action: '操作',
    resourceType: '对象',
    resourceId: '对象标识',
    actorId: '操作者标识',
    from: '开始时间',
    to: '结束时间',
  };
  const entries = Object.entries(filters) as Array<
    [keyof AuditFilters, string]
  >;
  const activeFilters = entries.filter(([, value]) => value);
  if (!activeFilters.length) return '全部记录';

  return activeFilters
    .map(([key, value]) => {
      const displayValue =
        key === 'action'
          ? actionLabel(value)
          : key === 'resourceType'
            ? resourceLabel(value)
            : key === 'from' || key === 'to'
              ? formatDate(value)
              : value;
      return `${labels[key]}：${displayValue}`;
    })
    .join('；');
}

function AuditLogPage() {
  const [page, setPage] = useState(1);
  const [draftFilters, setDraftFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const listQuery = useQuery({
    queryKey: ['admin-audit-logs', page, filters],
    queryFn: () =>
      apiGet<PageResult<AuditLog>>(
        buildAuditQuery(filters, { page, pageSize: PAGE_SIZE })
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      apiDownload(
        buildAuditQuery(filters, undefined, '/api/admin/exports/audit-logs.csv')
      ),
    onSuccess: ({ blob, filename }) => {
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename || 'audit-logs.csv';
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setExportOpen(false);
      toast.success('审计日志已导出');
    },
  });

  function openExportDialog() {
    exportMutation.reset();
    setExportOpen(true);
  }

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
      action: draftFilters.action.trim(),
      resourceType: draftFilters.resourceType.trim(),
      resourceId: draftFilters.resourceId.trim(),
      actorId: draftFilters.actorId.trim(),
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

  const columns: Column<AuditLog>[] = [
    {
      id: 'createdAt',
      header: '时间',
      className: 'whitespace-nowrap',
      cell: (log) => formatDate(log.createdAt),
    },
    {
      id: 'action',
      header: '操作',
      className: 'max-w-[180px]',
      cell: (log) => actionLabel(log.action),
    },
    {
      id: 'resourceType',
      header: '对象',
      cell: (log) => resourceLabel(log.resourceType),
    },
    {
      id: 'resourceId',
      header: '对象标识',
      className: 'max-w-[180px] break-all font-mono text-xs',
      cell: (log) => (
        <span className="text-muted-foreground block font-mono text-xs break-all select-text">
          {log.resourceId || '—'}
        </span>
      ),
    },
    {
      id: 'actorId',
      header: '操作者标识',
      className: 'max-w-[180px] break-all font-mono text-xs',
      cell: (log) => (
        <span className="text-muted-foreground block font-mono text-xs break-all select-text">
          {log.actorId || '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="审计日志"
        description="查询管理操作和处理记录；可按时间、对象或操作者筛选。"
        action={
          <Button
            variant="outline"
            onClick={openExportDialog}
            disabled={exportMutation.isPending}
          >
            <Download className="size-4" />
            导出当前筛选
          </Button>
        }
      />

      {exportMutation.error && !exportOpen && (
        <AdminErrorState
          error={exportMutation.error}
          onRetry={() => exportMutation.mutate()}
          retrying={exportMutation.isPending}
          title="导出审计记录失败"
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
          <form className="space-y-4" onSubmit={applyFilters}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="audit-action">操作</Label>
                <Select
                  value={draftFilters.action || undefined}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      action: value === 'all' ? '' : (value ?? ''),
                    }))
                  }
                >
                  <SelectTrigger id="audit-action">
                    <SelectValue placeholder="全部操作" />
                  </SelectTrigger>
                  <SelectContent>
                    {AUDIT_ACTION_FILTERS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="audit-resourceType">对象</Label>
                <Select
                  value={draftFilters.resourceType || undefined}
                  onValueChange={(value) =>
                    setDraftFilters((current) => ({
                      ...current,
                      resourceType: value === 'all' ? '' : (value ?? ''),
                    }))
                  }
                >
                  <SelectTrigger id="audit-resourceType">
                    <SelectValue placeholder="全部对象" />
                  </SelectTrigger>
                  <SelectContent>
                    {AUDIT_RESOURCE_FILTERS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {[
                ['resourceId', '对象标识'],
                ['actorId', '操作者标识'],
              ].map(([name, label]) => (
                <div key={name} className="space-y-2">
                  <Label htmlFor={`audit-${name}`}>{label}</Label>
                  <Input
                    id={`audit-${name}`}
                    value={draftFilters[name as keyof AuditFilters]}
                    onChange={(event) =>
                      setDraftFilters((current) => ({
                        ...current,
                        [name]: event.target.value,
                      }))
                    }
                  />
                </div>
              ))}
              <div className="space-y-2">
                <Label htmlFor="audit-from">开始时间</Label>
                <Input
                  id="audit-from"
                  type="datetime-local"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      from: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="audit-to">结束时间</Label>
                <Input
                  id="audit-to"
                  type="datetime-local"
                  value={draftFilters.to}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      to: event.target.value,
                    }))
                  }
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
            rowKey={(log) => log.id}
            columnPreferenceKey="audit-logs"
            tableLabel="审计日志列表"
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
            emptyText="当前筛选范围没有审计记录。"
          />
        </CardContent>
      </Card>

      <Dialog
        open={exportOpen}
        onOpenChange={(open) => {
          if (open) exportMutation.reset();
          setExportOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>导出当前筛选</DialogTitle>
            <DialogDescription>
              导出当前筛选的审计记录；本次导出会留下操作记录。
            </DialogDescription>
          </DialogHeader>
          {exportMutation.error && (
            <AdminErrorState
              error={exportMutation.error}
              onRetry={() => exportMutation.mutate()}
              retrying={exportMutation.isPending}
              title="导出审计记录失败"
              compact
            />
          )}
          <dl className="bg-muted/30 grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-[100px_1fr]">
            <dt className="text-muted-foreground">资源</dt>
            <dd>审计日志</dd>
            <dt className="text-muted-foreground">当前筛选</dt>
            <dd className="break-all">{formatFilterSummary(filters)}</dd>
          </dl>
          <DialogFooter>
            <Button variant="outline" onClick={() => setExportOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
            >
              <Download className="size-4" />
              {exportMutation.isPending ? '导出中' : '确认导出'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/audit-log')({
  component: AuditLogPage,
});
