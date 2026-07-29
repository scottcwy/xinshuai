import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { FileText } from 'lucide-react';
import { toast } from 'sonner';

import {
  apiGet,
  apiPost,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { htmlToPlainText } from '@/lib/utils';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { adminTableLabels } from '@/components/admin/admin-labels';
import {
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import {
  assignmentDocHasText,
  emptyAssignmentDoc,
} from '@/components/assignment-doc-editor';
import { DataTable, type Column } from '@/components/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import {
  normalizeAdminCourse,
  normalizeAdminCourseAssignment,
  normalizeAdminSubmission,
  normalizeAdminSubmissionReview,
  type AdminSubmission,
  type AdminSubmissionAttachment,
  type AdminSubmissionReview,
} from './-course-types';
import { GradingAssignmentSelector } from './-grading-assignment-selector';
import {
  GradingInvalidateDialog,
  GradingReviewDialog,
} from './-grading-review-dialog';
import {
  ASSIGNMENT_PAGE_SIZE,
  EMPTY_REVIEW_FORM,
  formatDate,
  PAGE_SIZE,
  reviewSchema,
  STATUS_FILTERS,
  statusBadge,
  type StatusFilter,
} from './-grading-shared';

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
          {item.userName && item.userEmail && (
            <p className="text-muted-foreground text-xs break-all">
              {item.userEmail}
            </p>
          )}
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
          {htmlToPlainText(item.contentHtml) || '无文本内容'}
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
      <GradingAssignmentSelector
        permissionsQuery={permissionsQuery}
        canReadSubmissions={canReadSubmissions}
        canReadCourses={canReadCourses}
        canReadAssignments={canReadAssignments}
        canUseSelectors={canUseSelectors}
        coursesQuery={coursesQuery}
        assignmentsQuery={assignmentsQuery}
        selectedCourseId={selectedCourseId}
        setSelectedCourseId={setSelectedCourseId}
        selectedAssignmentId={selectedAssignmentId}
        setSelectedAssignmentId={setSelectedAssignmentId}
        setStatusFilter={setStatusFilter}
        setSubmissionsPage={setSubmissionsPage}
        courses={courses}
        courseAssignments={courseAssignments}
      />

      {/* Submissions table */}
      {selectedAssignmentId && (
        <Card>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="grading-status-filter">队列筛选</Label>
              <Select
                value={statusFilter}
                items={STATUS_FILTERS}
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
              labels={adminTableLabels}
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
      <GradingReviewDialog
        activeSubmission={activeSubmission}
        onOpenChange={(open) => {
          if (!open) closeSubmissionDialog();
          else if (activeSubmission) setActiveSubmission(activeSubmission);
        }}
        onClose={closeSubmissionDialog}
        canReview={canReview}
        reviewForm={reviewForm}
        reviewMutation={reviewMutation}
        onRetryReview={() => {
          if (reviewMutation.variables) {
            reviewMutation.mutate(reviewMutation.variables);
          }
        }}
        onReloadReviewConflict={() => reloadAfterConflict(reviewMutation)}
        attachmentDownloadMutation={attachmentDownloadMutation}
        onRetryAttachmentDownload={retryAttachmentDownload}
        reviewsQuery={reviewsQuery}
        reviewsPage={reviewsPage}
        setReviewsPage={setReviewsPage}
        feedbackDoc={feedbackDoc}
        setFeedbackDoc={setFeedbackDoc}
        invalidatePending={invalidateMutation.isPending}
        onOpenInvalidateDialog={openInvalidateDialog}
      />

      {/* Invalidate review dialog */}
      <GradingInvalidateDialog
        invalidateTarget={invalidateTarget}
        onClose={closeInvalidateDialog}
        invalidationReason={invalidationReason}
        setInvalidationReason={setInvalidationReason}
        onSubmit={submitInvalidate}
        mutation={invalidateMutation}
        onRetry={() => {
          if (invalidateMutation.variables) {
            invalidateMutation.mutate(invalidateMutation.variables);
          }
        }}
        onReload={() => reloadAfterConflict(invalidateMutation)}
      />
    </div>
  );
}

export const Route = createFileRoute('/admin/grading')({
  component: GradingPage,
});
