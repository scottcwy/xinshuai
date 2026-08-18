import { useEffect, useMemo, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AlertTriangle, Ban, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  ApiError,
  apiGet,
  apiPost,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminConflictState,
  AdminEmptyState,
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

import {
  AdminUserSearchPicker,
  getAdminFieldError,
} from './-admin-entity-pickers';

interface CourseOption {
  id: string;
  title: string;
  accessPolicy: 'free' | 'restricted';
  isPublished: boolean;
}

interface CourseAccessGrant {
  id: string;
  courseId: string;
  userId: string;
  sourceType: 'manual' | 'order' | 'compensation' | string;
  sourceId: string | null;
  startsAt: string;
  expiresAt: string;
  grantedBy: string;
  reason: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  createdAt: string;
}

interface CourseAccessGrantWithUser extends CourseAccessGrant {
  userName: string | null;
  userEmail: string | null;
}

const PAGE_SIZE = 20;
const COURSE_PAGE_SIZE = 100;

const grantSchema = z.object({
  userId: z.string().trim().min(1, '请选择用户'),
  days: z
    .string()
    .trim()
    .regex(/^\d+$/, '天数必须是正整数')
    .refine((value) => Number(value) > 0, '天数必须是正整数'),
  reason: z
    .string()
    .trim()
    .min(1, '请输入赠送原因')
    .max(2000, '原因不能超过 2000 个字符'),
});

type GrantFormValues = z.infer<typeof grantSchema>;

const EMPTY_GRANT_FORM: GrantFormValues = {
  userId: '',
  days: '',
  reason: '',
};

function buildGrantQuery(courseId: string, page: number) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  return `/api/admin/courses/${encodeURIComponent(courseId)}/access-grants?${params}`;
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function sourceLabel(sourceType: CourseAccessGrant['sourceType']) {
  return (
    {
      manual: '人工赠送',
      order: '课程订单',
      compensation: '延期补偿',
    }[sourceType] ?? '其他来源'
  );
}

function grantStatus(grant: CourseAccessGrant) {
  if (grant.revokedAt)
    return { label: '已撤销', variant: 'destructive' as const };
  const now = Date.now();
  if (new Date(grant.expiresAt).getTime() <= now) {
    return { label: '已过期', variant: 'secondary' as const };
  }
  if (new Date(grant.startsAt).getTime() > now) {
    return { label: '未生效', variant: 'outline' as const };
  }
  return { label: '有效', variant: 'default' as const };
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

function CourseAccessPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.hasPermission('course-access.write') ?? false;
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [page, setPage] = useState(1);
  const [grantOpen, setGrantOpen] = useState(false);
  const [revokingGrant, setRevokingGrant] =
    useState<CourseAccessGrantWithUser | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokePassword, setRevokePassword] = useState('');

  const coursesQuery = useQuery({
    queryKey: ['admin-courses', 'course-access-options'],
    queryFn: () =>
      fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<CourseOption>>(
            pageQuery('/api/admin/courses', { page, pageSize })
          ),
        COURSE_PAGE_SIZE
      ),
    retry: false,
  });

  const restrictedCourses = useMemo(
    () =>
      (coursesQuery.data?.items ?? []).filter(
        (course) => course.accessPolicy === 'restricted'
      ),
    [coursesQuery.data?.items]
  );
  const selectedCourse = restrictedCourses.find(
    (course) => course.id === selectedCourseId
  );

  useEffect(() => {
    if (
      selectedCourseId &&
      !restrictedCourses.some((course) => course.id === selectedCourseId)
    ) {
      setSelectedCourseId('');
      setPage(1);
    }
  }, [restrictedCourses, selectedCourseId]);

  const grantsQuery = useQuery({
    queryKey: ['admin-course-access-grants', selectedCourseId, page],
    queryFn: () =>
      apiGet<PageResult<CourseAccessGrantWithUser>>(
        buildGrantQuery(selectedCourseId, page)
      ),
    enabled: Boolean(selectedCourseId),
    retry: false,
  });

  const grantForm = useForm({
    defaultValues: EMPTY_GRANT_FORM,
    validators: { onSubmit: grantSchema },
    onSubmit: async ({ value }) => {
      if (!selectedCourseId) return;
      await grantMutation.mutateAsync({
        courseId: selectedCourseId,
        userId: value.userId.trim(),
        days: Number(value.days),
        reason: value.reason.trim(),
      });
    },
  });

  const grantMutation = useMutation({
    mutationFn: (input: {
      courseId: string;
      userId: string;
      days: number;
      reason: string;
    }) =>
      apiPost<CourseAccessGrant>(
        `/api/admin/courses/${encodeURIComponent(input.courseId)}/access-grants`,
        {
          userId: input.userId,
          days: input.days,
          reason: input.reason,
        }
      ),
    onSuccess: (_data, variables) => {
      toast.success('课程访问资格已创建');
      setGrantOpen(false);
      grantForm.reset();
      queryClient.invalidateQueries({
        queryKey: ['admin-course-access-grants', variables.courseId],
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (input: {
      grantId: string;
      courseId: string;
      reason: string;
      currentPassword: string;
    }) =>
      apiPost<CourseAccessGrant>(
        `/api/admin/access-grants/${encodeURIComponent(input.grantId)}/revoke`,
        { reason: input.reason, currentPassword: input.currentPassword }
      ),
    onSuccess: (_data, variables) => {
      toast.success('课程访问资格已撤销');
      setRevokingGrant(null);
      setRevokeReason('');
      setRevokePassword('');
      queryClient.invalidateQueries({
        queryKey: ['admin-course-access-grants', variables.courseId],
      });
    },
  });

  function closeGrantDialog() {
    if (grantMutation.isPending) return;
    grantMutation.reset();
    grantForm.reset();
    setGrantOpen(false);
  }

  function openRevokeDialog(grant: CourseAccessGrantWithUser) {
    revokeMutation.reset();
    setRevokeReason('');
    setRevokePassword('');
    setRevokingGrant(grant);
  }

  function closeRevokeDialog() {
    if (revokeMutation.isPending) return;
    revokeMutation.reset();
    setRevokingGrant(null);
    setRevokeReason('');
    setRevokePassword('');
  }

  function reloadAfterConflict(mutation: { reset: () => void }) {
    mutation.reset();
    void grantsQuery.refetch();
  }

  const columns: Column<CourseAccessGrantWithUser>[] = [
    {
      id: 'recipient',
      header: '被赠送用户',
      className: 'min-w-[180px]',
      cell: (grant) => (
        <div className="min-w-0">
          <p className="truncate">{grant.userName || grant.userEmail || '—'}</p>
          {grant.userName && grant.userEmail ? (
            <p className="text-muted-foreground truncate text-xs">
              {grant.userEmail}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: 'source',
      header: '来源',
      cell: (grant) => (
        <Badge variant="outline">{sourceLabel(grant.sourceType)}</Badge>
      ),
    },
    {
      id: 'period',
      header: '生效区间',
      className: 'min-w-[190px] whitespace-nowrap',
      cell: (grant) => (
        <div className="text-sm">
          <p>{formatDate(grant.startsAt)}</p>
          <p className="text-muted-foreground">
            至 {formatDate(grant.expiresAt)}
          </p>
        </div>
      ),
    },
    {
      id: 'status',
      header: '状态',
      cell: (grant) => {
        const status = grantStatus(grant);
        return <Badge variant={status.variant}>{status.label}</Badge>;
      },
    },
    {
      id: 'reason',
      header: '原因',
      className: 'max-w-[260px]',
      cell: (grant) => (
        <span className="block max-w-[260px] truncate" title={grant.reason}>
          {grant.reason || '—'}
        </span>
      ),
    },
    {
      id: 'audit',
      header: '流水记录',
      className: 'min-w-[180px] max-w-[240px]',
      cell: (grant) => (
        <div className="space-y-1 text-xs">
          <p className="text-muted-foreground">
            创建于 {formatDate(grant.createdAt)}
          </p>
          {grant.revokedAt && (
            <p className="text-destructive break-words">
              {`撤销于 ${formatDate(grant.revokedAt)}；${grant.revokeReason || '未提供原因'}`}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[80px]',
      cell: (grant) =>
        grant.revokedAt || !canWrite ? (
          <span className="text-muted-foreground text-xs">无操作</span>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 sm:size-8"
            onClick={() => openRevokeDialog(grant)}
            disabled={revokeMutation.isPending}
            aria-label="撤销当前课程访问资格"
            title="撤销课程访问资格"
          >
            <Ban className="size-4" />
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="课程资格"
        description="按来源查看课程访问资格历史；人工赠送会新增独立记录，撤销只影响当前记录。"
        action={
          canWrite ? (
            <Button
              onClick={() => {
                grantMutation.reset();
                setGrantOpen(true);
              }}
              disabled={!selectedCourseId || grantMutation.isPending}
            >
              <Plus className="size-4" />
              人工赠送资格
            </Button>
          ) : undefined
        }
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="课程资格流水" />
      )}

      {coursesQuery.isPending && (
        <div
          className="space-y-3"
          role="status"
          aria-busy="true"
          aria-label="正在加载课程"
        >
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-full max-w-2xl" />
        </div>
      )}
      {coursesQuery.isError && (
        <AdminErrorState
          error={coursesQuery.error}
          onRetry={() => coursesQuery.refetch()}
          retrying={coursesQuery.isFetching}
        />
      )}
      {coursesQuery.isSuccess && restrictedCourses.length === 0 && (
        <AdminEmptyState
          title="暂无受限课程"
          description="课程资格只适用于采用受限访问策略的课程。"
        />
      )}
      {coursesQuery.isSuccess && restrictedCourses.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">选择受限课程</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="max-w-2xl space-y-2">
              <Label htmlFor="course-access-course">课程</Label>
              <Select
                value={selectedCourseId || undefined}
                onValueChange={(value) => {
                  setSelectedCourseId(value ?? '');
                  setPage(1);
                }}
              >
                <SelectTrigger id="course-access-course" className="w-full">
                  <SelectValue placeholder="请选择受限课程" />
                </SelectTrigger>
                <SelectContent>
                  {restrictedCourses.map((course) => (
                    <SelectItem key={course.id} value={course.id}>
                      <span className="min-w-0 truncate">{course.title}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedCourse && !selectedCourse.isPublished && (
                <p className="text-destructive text-xs" role="alert">
                  当前课程尚未发布，不能添加人工访问资格。
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {selectedCourseId && grantsQuery.isError && (
        <AdminErrorState
          error={grantsQuery.error}
          onRetry={() => grantsQuery.refetch()}
          retrying={grantsQuery.isFetching}
        />
      )}

      {selectedCourseId && !grantsQuery.isError && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {selectedCourse?.title || '课程'}的资格流水
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              columns={columns}
              data={grantsQuery.data?.items ?? []}
              total={grantsQuery.data?.total ?? 0}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              rowKey={(grant) => grant.id}
              columnPreferenceKey="course-access-grants"
              tableLabel="课程访问资格流水"
              emptyText="当前课程没有资格流水。"
              onRefresh={() => grantsQuery.refetch()}
              loading={grantsQuery.isFetching}
              error={grantsQuery.error}
            />
          </CardContent>
        </Card>
      )}

      <Dialog
        open={grantOpen}
        onOpenChange={(open) => {
          if (!open) closeGrantDialog();
          else setGrantOpen(true);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>人工赠送课程资格</DialogTitle>
            <DialogDescription>
              这会为当前受限课程新增一条独立资格记录，不会修改历史流水。
            </DialogDescription>
          </DialogHeader>
          {grantMutation.error && (
            <MutationFeedback
              error={grantMutation.error}
              onRetry={() => {
                if (grantMutation.variables) {
                  grantMutation.mutate(grantMutation.variables);
                }
              }}
              onReload={() => reloadAfterConflict(grantMutation)}
              retrying={grantMutation.isPending}
            />
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void grantForm.handleSubmit();
            }}
            className="space-y-4 py-2"
          >
            <grantForm.Field name="userId">
              {(field) => (
                <AdminUserSearchPicker
                  id="course-access-user"
                  value={String(field.state.value ?? '')}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  error={getAdminFieldError(field)}
                  disabled={grantMutation.isPending}
                />
              )}
            </grantForm.Field>
            <grantForm.Field name="days">
              {(field) => (
                <TextField
                  field={field}
                  label="资格天数"
                  type="number"
                  placeholder="例如 30"
                  required
                  disabled={grantMutation.isPending}
                />
              )}
            </grantForm.Field>
            <grantForm.Field name="reason">
              {(field) => {
                const error = getAdminFieldError(field);
                return (
                  <div className="space-y-2">
                    <Label htmlFor={field.name}>赠送原因</Label>
                    <Textarea
                      id={field.name}
                      name={field.name}
                      value={String(field.state.value ?? '')}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      onBlur={field.handleBlur}
                      placeholder="记录本次人工赠送的原因"
                      rows={4}
                      required
                      disabled={grantMutation.isPending}
                      aria-invalid={error ? true : undefined}
                    />
                    {error && (
                      <p className="text-destructive text-sm">{error}</p>
                    )}
                  </div>
                );
              }}
            </grantForm.Field>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeGrantDialog}
                disabled={grantMutation.isPending}
              >
                取消
              </Button>
              <Button type="submit" disabled={grantMutation.isPending}>
                {grantMutation.isPending ? '提交中' : '创建资格'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(revokingGrant)}
        onOpenChange={(open) => {
          if (!open) closeRevokeDialog();
          else if (revokingGrant) setRevokingGrant(revokingGrant);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>撤销课程访问资格</DialogTitle>
            <DialogDescription>
              撤销只标记当前资格记录，不删除学习进度、提交或其他资格；此操作需要当前密码。
            </DialogDescription>
          </DialogHeader>
          {revokeMutation.error && (
            <MutationFeedback
              error={revokeMutation.error}
              onRetry={() => {
                if (revokeMutation.variables) {
                  revokeMutation.mutate(revokeMutation.variables);
                }
              }}
              onReload={() => reloadAfterConflict(revokeMutation)}
              retrying={revokeMutation.isPending}
            />
          )}
          {revokingGrant && (
            <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm">
              <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
              <dl className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[88px_1fr]">
                <dt className="text-muted-foreground">目标用户</dt>
                <dd className="min-w-0 break-words">
                  <p className="truncate">
                    {revokingGrant.userName || revokingGrant.userEmail || '—'}
                  </p>
                  {revokingGrant.userName && revokingGrant.userEmail ? (
                    <p className="text-muted-foreground truncate text-xs">
                      {revokingGrant.userEmail}
                    </p>
                  ) : null}
                </dd>
                <dt className="text-muted-foreground">来源</dt>
                <dd>{sourceLabel(revokingGrant.sourceType)}</dd>
                <dt className="text-muted-foreground">生效区间</dt>
                <dd className="min-w-0 break-words">
                  {formatDate(revokingGrant.startsAt)} 至{' '}
                  {formatDate(revokingGrant.expiresAt)}
                </dd>
                <dt className="text-muted-foreground">操作后果</dt>
                <dd className="min-w-0 break-words">
                  该条资格将不可再用于课程访问；历史学习进度和其他来源资格不受影响。
                </dd>
              </dl>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="revoke-access-reason">撤销原因</Label>
            <Textarea
              id="revoke-access-reason"
              value={revokeReason}
              onChange={(event) => setRevokeReason(event.target.value)}
              placeholder="输入撤销原因"
              rows={3}
              disabled={revokeMutation.isPending}
              aria-required="true"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="revoke-access-password">当前密码</Label>
            <Input
              id="revoke-access-password"
              type="password"
              value={revokePassword}
              onChange={(event) => setRevokePassword(event.target.value)}
              autoComplete="current-password"
              disabled={revokeMutation.isPending}
              required
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeRevokeDialog}
              disabled={revokeMutation.isPending}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!revokingGrant || !revokeReason.trim() || !revokePassword) {
                  return;
                }
                revokeMutation.mutate({
                  grantId: revokingGrant.id,
                  courseId: revokingGrant.courseId,
                  reason: revokeReason.trim(),
                  currentPassword: revokePassword,
                });
              }}
              disabled={
                !revokingGrant ||
                !revokeReason.trim() ||
                !revokePassword ||
                revokeMutation.isPending
              }
            >
              <Ban className="size-4" />
              {revokeMutation.isPending ? '处理中' : '确认撤销'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/course-access')({
  component: CourseAccessPage,
});
