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
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  MessageSquare,
  Plus,
  Undo2,
} from 'lucide-react';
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
  AdminForbiddenState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import {
  AssignmentDocEditor,
  assignmentDocHasText,
  emptyAssignmentDoc,
} from '@/components/assignment-doc-editor';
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
  normalizeAdminCourse,
  normalizeAdminCourseAssignment,
  normalizeAdminSubmission,
  normalizeAdminSubmissionReview,
  type AdminSubmission,
  type AdminSubmissionAttachment,
  type AdminSubmissionReview,
} from './-course-types';
import { formatMediaBytes } from './-media-types';

const PAGE_SIZE = 20;
const ASSIGNMENT_PAGE_SIZE = 100;

// Grading queue filters mirror the derived-status contract of
// GET /api/admin/assignments/:assignmentId/submissions?status=…
const STATUS_FILTERS = [
  { value: 'all', label: '全部提交' },
  { value: 'pending', label: '待批改' },
  { value: 'reviewed', label: '已批改' },
  { value: 'superseded', label: '已过期尝试' },
  { value: 'late', label: '迟交' },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]['value'];

const reviewSchema = z.object({
  grade: z
    .string()
    .trim()
    .regex(/^\d+$/, '评分必须是 0 到 100 的整数')
    .refine((value) => Number(value) >= 0 && Number(value) <= 100, {
      message: '评分必须是 0 到 100 的整数',
    }),
});

type ReviewFormValues = z.infer<typeof reviewSchema>;

const EMPTY_REVIEW_FORM: ReviewFormValues = {
  grade: '',
};

// ── Helpers ──────────────────────────────────────────────────────

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function gradeLabel(grade: number | null) {
  if (grade == null) return '未评分';
  return `${grade} 分`;
}

function gradeVariant(grade: number | null) {
  if (grade == null) return 'outline' as const;
  if (grade >= 80) return 'default' as const;
  if (grade >= 60) return 'secondary' as const;
  return 'destructive' as const;
}

function statusBadge(status: AdminSubmission['status']) {
  if (status === 'pending') return <Badge variant="secondary">待批改</Badge>;
  if (status === 'reviewed') return <Badge>已批改</Badge>;
  if (status === 'superseded')
    return <Badge variant="outline">已过期尝试</Badge>;
  return null;
}

// ── Mutation feedback ────────────────────────────────────────────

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

// ── Page ─────────────────────────────────────────────────────────

function GradingPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canReadAssignments =
    permissionsQuery.data?.hasPermission('assignments.read') ?? false;
  const canReadSubmissions =
    permissionsQuery.data?.hasPermission('submissions.read') ?? false;
  const canReadCourses =
    permissionsQuery.data?.hasPermission('courses.read') ?? false;
  const canReview =
    permissionsQuery.data?.hasPermission('submissions.review') ?? false;

  // Course/assignment selector — teachers and admins share the same
  // course-scoped path; /api/admin/courses already narrows teachers
  // to their bound courses.
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<
    string | null
  >(null);

  // Submissions list
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [submissionsPage, setSubmissionsPage] = useState(1);

  // Review history pagination
  const [reviewsPage, setReviewsPage] = useState(1);

  // Selected submission & review dialog
  const [activeSubmission, setActiveSubmission] =
    useState<AdminSubmission | null>(null);

  // Rich-text feedback (restricted Tiptap doc; server mirrors plain text)
  const [feedbackDoc, setFeedbackDoc] = useState<unknown>(() =>
    emptyAssignmentDoc()
  );

  // Review invalidation dialog
  const [invalidateTarget, setInvalidateTarget] =
    useState<AdminSubmissionReview | null>(null);
  const [invalidationReason, setInvalidationReason] = useState('');

  const coursesQuery = useQuery({
    queryKey: ['admin-courses-for-grading'],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery('/api/admin/courses', { page, pageSize })
          ),
        ASSIGNMENT_PAGE_SIZE
      );
      return {
        ...result,
        items: result.items
          .map(normalizeAdminCourse)
          .filter((course) => course.id),
      };
    },
    enabled: canReadSubmissions && canReadCourses,
    retry: false,
  });

  // Course-scoped assignments — never the unscoped global list.
  const assignmentsQuery = useQuery({
    queryKey: ['admin-course-assignments-for-grading', selectedCourseId],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery(
              `/api/admin/courses/${encodeURIComponent(selectedCourseId!)}/assignments`,
              { page, pageSize }
            )
          ),
        ASSIGNMENT_PAGE_SIZE
      );
      return {
        ...result,
        items: result.items
          .map(normalizeAdminCourseAssignment)
          .filter((item) => item.id),
      };
    },
    enabled:
      canReadSubmissions && canReadAssignments && Boolean(selectedCourseId),
    retry: false,
  });

  // Submissions query — only when an assignment is selected
  const submissionsQuery = useQuery({
    queryKey: [
      'admin-submissions',
      selectedAssignmentId,
      statusFilter,
      submissionsPage,
    ],
    queryFn: async () => {
      const base = `/api/admin/assignments/${encodeURIComponent(selectedAssignmentId!)}/submissions`;
      const url =
        statusFilter === 'all'
          ? pageQuery(base, { page: submissionsPage, pageSize: PAGE_SIZE })
          : `${base}?page=${submissionsPage}&pageSize=${PAGE_SIZE}&status=${statusFilter}`;
      const result = await apiGet<PageResult<unknown>>(url);
      return {
        ...result,
        items: result.items.map(normalizeAdminSubmission),
      };
    },
    enabled: Boolean(selectedAssignmentId) && canReadSubmissions,
    placeholderData: keepPreviousData,
    retry: false,
  });

  // Reviews query — only when a submission is selected in the dialog
  const reviewsQuery = useQuery({
    queryKey: ['admin-reviews', activeSubmission?.id, reviewsPage],
    queryFn: async () => {
      const result = await apiGet<PageResult<unknown>>(
        pageQuery(
          `/api/admin/submissions/${encodeURIComponent(activeSubmission!.id)}/reviews`,
          { page: reviewsPage, pageSize: PAGE_SIZE }
        )
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminSubmissionReview),
      };
    },
    enabled: Boolean(activeSubmission),
    retry: false,
  });

  // Review form
  const reviewForm = useForm({
    defaultValues: EMPTY_REVIEW_FORM,
    validators: { onSubmit: reviewSchema },
    onSubmit: async ({ value }) => {
      if (!activeSubmission) return;
      if (!assignmentDocHasText(feedbackDoc)) {
        toast.error('请输入批改反馈');
        return;
      }
      await reviewMutation.mutateAsync({
        submissionId: activeSubmission.id,
        grade: Number(value.grade),
        feedbackDoc,
      });
    },
  });

  // Review mutation — server mirrors feedbackDoc into plain-text feedback
  const reviewMutation = useMutation({
    mutationFn: (input: {
      submissionId: string;
      grade: number;
      feedbackDoc: unknown;
    }) =>
      apiPost<AdminSubmissionReview>(
        `/api/admin/submissions/${encodeURIComponent(input.submissionId)}/reviews`,
        {
          grade: input.grade,
          feedbackDoc: input.feedbackDoc,
        }
      ),
    onSuccess: () => {
      toast.success('批改已提交');
      reviewForm.reset();
      setFeedbackDoc(emptyAssignmentDoc());
      queryClient.invalidateQueries({
        queryKey: ['admin-reviews', activeSubmission?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ['admin-submissions'],
      });
    },
  });

  // Invalidate mutation — reviews are withdrawn with a reason, never deleted
  const invalidateMutation = useMutation({
    mutationFn: (input: { reviewId: string; reason: string }) =>
      apiPost<AdminSubmissionReview>(
        `/api/admin/submission-reviews/${encodeURIComponent(input.reviewId)}/invalidate`,
        {
          reason: input.reason,
        }
      ),
    onSuccess: () => {
      toast.success('批改已撤回');
      setInvalidateTarget(null);
      setInvalidationReason('');
      queryClient.invalidateQueries({
        queryKey: ['admin-reviews', activeSubmission?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ['admin-submissions'],
      });
    },
  });

  const attachmentDownloadMutation = useMutation({
    mutationFn: async (attachment: AdminSubmissionAttachment) => {
      const result = await apiPost<{
        downloadUrl: string;
        expiresAt: string;
      }>(
        `/api/admin/submission-attachments/${encodeURIComponent(attachment.id)}/download-token`
      );
      return result;
    },
    onSuccess: ({ downloadUrl }) => {
      window.location.assign(downloadUrl);
    },
  });

  function openSubmission(submission: AdminSubmission) {
    reviewMutation.reset();
    attachmentDownloadMutation.reset();
    reviewForm.reset();
    setFeedbackDoc(emptyAssignmentDoc());
    setReviewsPage(1);
    setActiveSubmission(submission);
  }

  function closeSubmissionDialog() {
    if (reviewMutation.isPending || attachmentDownloadMutation.isPending)
      return;
    reviewMutation.reset();
    attachmentDownloadMutation.reset();
    reviewForm.reset();
    setFeedbackDoc(emptyAssignmentDoc());
    setReviewsPage(1);
    setActiveSubmission(null);
  }

  function openInvalidateDialog(review: AdminSubmissionReview) {
    invalidateMutation.reset();
    setInvalidationReason('');
    setInvalidateTarget(review);
  }

  function closeInvalidateDialog() {
    if (invalidateMutation.isPending) return;
    invalidateMutation.reset();
    setInvalidationReason('');
    setInvalidateTarget(null);
  }

  function submitInvalidate() {
    if (!invalidateTarget || invalidateMutation.isPending) return;
    const reason = invalidationReason.trim();
    if (!reason) return;
    invalidateMutation.mutate({ reviewId: invalidateTarget.id, reason });
  }

  function retryAttachmentDownload() {
    if (attachmentDownloadMutation.variables) {
      attachmentDownloadMutation.mutate(attachmentDownloadMutation.variables);
    }
  }

  function reloadAfterConflict(mutation: { reset: () => void }) {
    mutation.reset();
    void reviewsQuery.refetch();
  }

  // ── Submissions columns ──────────────────────────────────────

  const submissionColumns: Column<AdminSubmission>[] = [
    {
      id: 'userId',
      header: '学员',
      className: 'min-w-[140px]',
      cell: (item) => (
        <div className="min-w-0">
          <p className="font-medium break-words">
            {item.userName || item.userEmail || '未命名用户'}
          </p>
          <p className="text-muted-foreground font-mono text-xs break-all">
            {item.userId}
          </p>
        </div>
      ),
    },
    {
      id: 'attemptNo',
      header: '尝试次数',
      cell: (item) => <Badge variant="outline">第 {item.attemptNo} 次</Badge>,
    },
    {
      id: 'status',
      header: '状态',
      className: 'min-w-[120px]',
      cell: (item) => (
        <div className="flex flex-wrap items-center gap-1">
          {statusBadge(item.status) ?? (
            <span className="text-muted-foreground text-xs">—</span>
          )}
          {item.isLate && <Badge variant="destructive">迟交</Badge>}
        </div>
      ),
    },
    {
      id: 'submittedAt',
      header: '提交时间',
      className: 'min-w-[170px] whitespace-nowrap',
      cell: (item) => formatDate(item.submittedAt),
    },
    {
      id: 'content',
      header: '提交内容',
      className: 'min-w-[200px] max-w-[320px]',
      cell: (item) => (
        <p className="text-muted-foreground line-clamp-2 text-xs">
          {item.contentHtml || '无文本内容'}
        </p>
      ),
    },
    {
      id: 'actions',
      header: '操作',
      enableHiding: false,
      className: 'w-[110px]',
      cell: (item) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => openSubmission(item)}
          disabled={reviewMutation.isPending}
          className="w-full"
        >
          查看 / 批改
        </Button>
      ),
    },
  ];

  // ── Reviews list render ──────────────────────────────────────

  function renderReviews() {
    if (!activeSubmission) return null;

    if (reviewsQuery.isPending) {
      return (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div
              key={i}
              className="flex items-start gap-3 rounded-md border p-3"
            >
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (reviewsQuery.isError) {
      return (
        <AdminErrorState
          error={reviewsQuery.error}
          onRetry={() => reviewsQuery.refetch()}
          retrying={reviewsQuery.isFetching}
          title="加载批改历史失败"
          compact
        />
      );
    }

    const reviews = reviewsQuery.data?.items ?? [];
    const reviewTotal = reviewsQuery.data?.total ?? 0;
    const reviewTotalPages = Math.max(1, Math.ceil(reviewTotal / PAGE_SIZE));

    if (reviews.length === 0) {
      return (
        <AdminEmptyState
          title="暂无批改记录"
          description="该提交尚未被批改，请在下方填写评分和反馈。"
        />
      );
    }

    return (
      <div className="space-y-3">
        {reviews.map((review) => {
          const invalidated = Boolean(review.invalidatedAt);
          return (
            <div
              key={review.id}
              className={
                invalidated
                  ? 'flex items-start gap-3 rounded-md border p-3 opacity-70'
                  : 'flex items-start gap-3 rounded-md border p-3'
              }
            >
              <div className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full">
                <MessageSquare className="text-muted-foreground size-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">
                    {review.reviewerName || review.reviewerId || '未命名教师'}
                  </span>
                  <Badge variant={gradeVariant(review.grade)}>
                    {gradeLabel(review.grade)}
                  </Badge>
                  {invalidated && <Badge variant="destructive">已撤回</Badge>}
                  <span className="text-muted-foreground text-xs">
                    {formatDate(review.createdAt)}
                  </span>
                  {canReview && !invalidated && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-auto h-7 px-2 text-xs"
                      onClick={() => openInvalidateDialog(review)}
                      disabled={invalidateMutation.isPending}
                    >
                      <Undo2 className="size-3.5" />
                      撤回
                    </Button>
                  )}
                </div>
                <p
                  className={
                    invalidated
                      ? 'text-muted-foreground text-sm leading-6 break-words whitespace-pre-wrap line-through'
                      : 'text-muted-foreground text-sm leading-6 break-words whitespace-pre-wrap'
                  }
                >
                  {review.feedback}
                </p>
                {invalidated && (
                  <p className="text-destructive text-xs">
                    已于 {formatDate(review.invalidatedAt)} 撤回 · 原因：
                    {review.invalidationReason || '—'}
                  </p>
                )}
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs">
          <span className="text-muted-foreground">
            批改历史第 {reviewsPage} / {reviewTotalPages} 页，共 {reviewTotal}{' '}
            条
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReviewsPage((page) => Math.max(1, page - 1))}
              disabled={reviewsPage <= 1 || reviewsQuery.isFetching}
              aria-label="上一页批改历史"
            >
              <ChevronLeft />
              上一页
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setReviewsPage((page) => Math.min(reviewTotalPages, page + 1))
              }
              disabled={
                reviewsPage >= reviewTotalPages || reviewsQuery.isFetching
              }
              aria-label="下一页批改历史"
            >
              下一页
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────

  const courses = coursesQuery.data?.items ?? [];
  const courseAssignments = assignmentsQuery.data?.items ?? [];
  const submissions = submissionsQuery.data?.items ?? [];
  const submissionsTotal = submissionsQuery.data?.total ?? 0;
  const canUseSelectors =
    canReadSubmissions && canReadCourses && canReadAssignments;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="提交与批改"
        description="按课程选择作业，筛选批改队列，查看每次批改历史并新增或撤回批改。"
      />

      {canReadSubmissions && !canReview && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="提交与批改" />
      )}

      {/* Course & assignment selector */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">选择课程与作业</CardTitle>
        </CardHeader>
        <CardContent>
          {permissionsQuery.isPending && (
            <Skeleton className="h-9 w-full max-w-sm" />
          )}
          {permissionsQuery.isError && (
            <AdminErrorState
              error={permissionsQuery.error}
              onRetry={() => permissionsQuery.refetch()}
              retrying={permissionsQuery.isFetching}
              title="加载批改权限失败"
              compact
            />
          )}
          {!permissionsQuery.isPending &&
            !permissionsQuery.isError &&
            !canReadSubmissions && (
              <AdminForbiddenState
                compact
                title="无提交读取权限"
                description="当前账号没有读取提交和批改历史的权限。"
              />
            )}
          {canReadSubmissions &&
            permissionsQuery.isSuccess &&
            !canReadCourses && (
              <AdminForbiddenState
                compact
                title="无课程读取权限"
                description="批改选择器需要读取当前账号可管理的课程范围。"
              />
            )}
          {canReadSubmissions &&
            permissionsQuery.isSuccess &&
            canReadCourses &&
            !canReadAssignments && (
              <AdminForbiddenState
                compact
                title="无作业读取权限"
                description="当前账号无法读取课程作业列表，不能进入批改选择器。"
              />
            )}
          {canUseSelectors && (
            <>
              {coursesQuery.isPending && (
                <Skeleton className="h-9 w-full max-w-sm" />
              )}
              {coursesQuery.isError && (
                <AdminErrorState
                  error={coursesQuery.error}
                  onRetry={() => coursesQuery.refetch()}
                  retrying={coursesQuery.isFetching}
                  title="加载课程列表失败"
                  compact
                />
              )}
              {coursesQuery.isSuccess && courses.length === 0 && (
                <AdminEmptyState
                  title="暂无可批改的课程"
                  description="当前账号名下没有可管理的课程。"
                />
              )}
              {coursesQuery.isSuccess && courses.length > 0 && (
                <div className="mb-4 space-y-2">
                  <Label htmlFor="grading-course-select">课程</Label>
                  <Select
                    value={selectedCourseId ?? 'none'}
                    onValueChange={(value) => {
                      setSelectedCourseId(value === 'none' ? null : value);
                      setSelectedAssignmentId(null);
                      setStatusFilter('all');
                      setSubmissionsPage(1);
                    }}
                  >
                    <SelectTrigger
                      id="grading-course-select"
                      className="w-full max-w-sm"
                    >
                      <SelectValue placeholder="请选择课程" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">请选择课程…</SelectItem>
                      {courses.map((course) => (
                        <SelectItem key={course.id} value={course.id}>
                          {course.title || course.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {selectedCourseId && assignmentsQuery.isPending && (
                <Skeleton className="h-9 w-full max-w-sm" />
              )}
              {selectedCourseId && assignmentsQuery.isError && (
                <AdminErrorState
                  error={assignmentsQuery.error}
                  onRetry={() => assignmentsQuery.refetch()}
                  retrying={assignmentsQuery.isFetching}
                  title="加载课程作业失败"
                  compact
                />
              )}
              {selectedCourseId &&
                assignmentsQuery.isSuccess &&
                courseAssignments.length === 0 && (
                  <AdminEmptyState
                    title="该课程暂无可批改作业"
                    description="当前课程还没有创建作业，请先在作业管理页创建。"
                  />
                )}
              {selectedCourseId &&
                assignmentsQuery.isSuccess &&
                courseAssignments.length > 0 && (
                  <div className="space-y-2">
                    <Label htmlFor="grading-assignment-select">课程作业</Label>
                    <Select
                      value={selectedAssignmentId ?? 'none'}
                      onValueChange={(value) => {
                        setSelectedAssignmentId(
                          value === 'none' ? null : value
                        );
                        setStatusFilter('all');
                        setSubmissionsPage(1);
                      }}
                    >
                      <SelectTrigger
                        id="grading-assignment-select"
                        className="w-full max-w-sm"
                      >
                        <SelectValue placeholder="请选择要批改的作业" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">请选择作业…</SelectItem>
                        {courseAssignments.map((assignment) => (
                          <SelectItem key={assignment.id} value={assignment.id}>
                            {assignment.name || '未命名作业'} ·{' '}
                            {assignment.isPublished ? '已发布' : '未发布'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Submissions table */}
      {selectedAssignmentId && (
        <Card>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="grading-status-filter">队列筛选</Label>
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value as StatusFilter);
                  setSubmissionsPage(1);
                }}
              >
                <SelectTrigger
                  id="grading-status-filter"
                  className="w-full max-w-[180px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTERS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DataTable
              columns={submissionColumns}
              data={submissions}
              total={submissionsTotal}
              page={submissionsPage}
              pageSize={PAGE_SIZE}
              onPageChange={setSubmissionsPage}
              rowKey={(item) => item.id}
              columnPreferenceKey="grading-submissions"
              tableLabel="提交列表"
              emptyText="该作业暂无学员提交。"
              onRefresh={() => submissionsQuery.refetch()}
              loading={submissionsQuery.isFetching}
              error={submissionsQuery.error}
            />
          </CardContent>
        </Card>
      )}

      {/* No assignment selected placeholder */}
      {!selectedAssignmentId &&
        coursesQuery.isSuccess &&
        courses.length > 0 && (
          <Card>
            <CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
              <FileText className="text-muted-foreground size-8" />
              <div>
                <p className="font-medium">选择作业开始批改</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  请先选择课程，再选择该课程下的作业，查看学员提交。
                </p>
              </div>
            </CardContent>
          </Card>
        )}

      {/* Review dialog */}
      <Dialog
        open={Boolean(activeSubmission)}
        onOpenChange={(open) => {
          if (!open) closeSubmissionDialog();
          else if (activeSubmission) setActiveSubmission(activeSubmission);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>提交详情与批改</DialogTitle>
            <DialogDescription>
              查看该提交的批改历史，并新增一条批改记录。
            </DialogDescription>
          </DialogHeader>

          {activeSubmission && (
            <>
              {/* Submission details */}
              <div className="bg-muted/30 space-y-2 rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">学员提交</span>
                  <Badge variant="outline">
                    第 {activeSubmission.attemptNo} 次
                  </Badge>
                  {statusBadge(activeSubmission.status)}
                  {activeSubmission.isLate && (
                    <Badge variant="destructive">迟交</Badge>
                  )}
                  <span className="text-muted-foreground text-xs">
                    {formatDate(activeSubmission.submittedAt)}
                  </span>
                </div>
                <p className="text-muted-foreground text-sm leading-6 break-words whitespace-pre-wrap">
                  {activeSubmission.contentHtml || '无文本内容'}
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-medium">提交附件</h3>
                {attachmentDownloadMutation.error && (
                  <AdminErrorState
                    error={attachmentDownloadMutation.error}
                    onRetry={retryAttachmentDownload}
                    retrying={attachmentDownloadMutation.isPending}
                    title="附件下载授权失败"
                    compact
                  />
                )}
                {activeSubmission.attachments.length === 0 ? (
                  <p className="text-muted-foreground rounded-md border p-3 text-sm">
                    本次提交没有附件。
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeSubmission.attachments.map((attachment) => (
                      <div
                        key={attachment.id}
                        className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {attachment.originalName || attachment.assetId}
                          </p>
                          <p className="text-muted-foreground mt-1 text-xs">
                            {formatMediaBytes(attachment.sizeBytes)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            attachmentDownloadMutation.mutate(attachment)
                          }
                          disabled={attachmentDownloadMutation.isPending}
                        >
                          <Download className="size-4" />
                          {attachmentDownloadMutation.isPending &&
                          attachmentDownloadMutation.variables?.id ===
                            attachment.id
                            ? '授权中'
                            : '下载附件'}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Review history */}
              <div className="space-y-2">
                <h3 className="text-sm font-medium">批改历史</h3>
                {renderReviews()}
              </div>

              {/* New review form */}
              {reviewMutation.error && (
                <MutationFeedback
                  error={reviewMutation.error}
                  onRetry={() => {
                    if (reviewMutation.variables) {
                      reviewMutation.mutate(reviewMutation.variables);
                    }
                  }}
                  onReload={() => reloadAfterConflict(reviewMutation)}
                  retrying={reviewMutation.isPending}
                />
              )}
              <form
                className="space-y-4 border-t pt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void reviewForm.handleSubmit();
                }}
              >
                <h3 className="text-sm font-medium">新增批改</h3>

                {canReview ? (
                  <reviewForm.Field name="grade">
                    {(field) => (
                      <div className="space-y-2">
                        <TextField
                          field={field}
                          label="评分（0-100 的整数）"
                          type="number"
                          placeholder="例如 85"
                          disabled={reviewMutation.isPending}
                        />
                      </div>
                    )}
                  </reviewForm.Field>
                ) : (
                  <AdminForbiddenState
                    compact
                    title="无批改权限"
                    description="当前账号只能查看提交和批改历史。"
                  />
                )}

                <div className="space-y-2">
                  <Label>批改反馈</Label>
                  <AssignmentDocEditor
                    value={feedbackDoc}
                    onChange={setFeedbackDoc}
                    placeholder="请输入对本次提交的批改反馈和建议"
                    disabled={reviewMutation.isPending || !canReview}
                    allowStrike={false}
                  />
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={closeSubmissionDialog}
                    disabled={reviewMutation.isPending}
                  >
                    取消
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      !canReview ||
                      reviewMutation.isPending ||
                      !assignmentDocHasText(feedbackDoc) ||
                      !reviewForm.state.values.grade.trim()
                    }
                  >
                    <Plus className="size-4" />
                    {reviewMutation.isPending ? '提交中' : '提交批改'}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Invalidate review dialog */}
      <Dialog
        open={Boolean(invalidateTarget)}
        onOpenChange={(open) => {
          if (!open) closeInvalidateDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>撤回批改</DialogTitle>
            <DialogDescription>
              撤回后该批改记录保留在历史中并标记为已撤回，需填写撤回原因。
            </DialogDescription>
          </DialogHeader>
          {invalidateMutation.error && (
            <MutationFeedback
              error={invalidateMutation.error}
              onRetry={() => {
                if (invalidateMutation.variables) {
                  invalidateMutation.mutate(invalidateMutation.variables);
                }
              }}
              onReload={() => reloadAfterConflict(invalidateMutation)}
              retrying={invalidateMutation.isPending}
            />
          )}
          <div className="space-y-2">
            <Label htmlFor="invalidation-reason">撤回原因</Label>
            <Textarea
              id="invalidation-reason"
              value={invalidationReason}
              onChange={(event) => setInvalidationReason(event.target.value)}
              placeholder="请说明撤回该批改的原因"
              rows={3}
              disabled={invalidateMutation.isPending}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeInvalidateDialog}
              disabled={invalidateMutation.isPending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={submitInvalidate}
              disabled={
                invalidateMutation.isPending || !invalidationReason.trim()
              }
            >
              <Undo2 className="size-4" />
              {invalidateMutation.isPending ? '撤回中' : '确认撤回'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/grading')({
  component: GradingPage,
});
