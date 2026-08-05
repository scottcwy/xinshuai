import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Inbox, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  apiGet,
  apiPost,
  fetchAllPages,
  pageQuery,
  type PageResult,
} from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminErrorState,
  AdminForbiddenState,
  AdminLoadingState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import {
  assignmentDocHasText,
  emptyAssignmentDoc,
} from '@/components/assignment-doc-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import {
  normalizeAdminSubmission,
  normalizeAdminSubmissionReview,
  type AdminSubmission,
  type AdminSubmissionAttachment,
  type AdminSubmissionReview,
} from './-course-types';
import {
  GradingInvalidateDialog,
  GradingReviewDialog,
} from './-grading-review-dialog';
import {
  EMPTY_REVIEW_FORM,
  formatDate,
  PAGE_SIZE,
  reviewSchema,
  statusBadge,
} from './-grading-shared';

const QUEUE_STATUSES = ['pending', 'reviewed', 'late', 'superseded'] as const;
const searchSchema = z.object({
  status: z.enum(QUEUE_STATUSES).optional(),
  courseId: z.string().trim().optional(),
});

type CourseOption = {
  id: string;
  title: string;
};

type GradingQueueItem = {
  id: string;
  assignmentId: string;
  assignmentName: string;
  assignmentVersionId: string;
  courseId: string;
  courseTitle: string;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  attemptNo: number;
  isLate: boolean;
  submittedAt: string;
  status: 'pending' | 'reviewed' | 'superseded';
};

function normalizeQueueItem(input: unknown): GradingQueueItem {
  const item = (input ?? {}) as Record<string, unknown>;
  const stringValue = (key: string) =>
    typeof item[key] === 'string' ? (item[key] as string) : '';
  const nullableString = (key: string) =>
    typeof item[key] === 'string' && item[key] ? (item[key] as string) : null;
  const attemptNo = item.attemptNo;
  return {
    id: stringValue('id'),
    assignmentId: stringValue('assignmentId'),
    assignmentName: stringValue('assignmentName'),
    assignmentVersionId: stringValue('assignmentVersionId'),
    courseId: stringValue('courseId'),
    courseTitle: stringValue('courseTitle'),
    userId: stringValue('userId'),
    userName: nullableString('userName'),
    userEmail: nullableString('userEmail'),
    attemptNo: typeof attemptNo === 'number' ? attemptNo : 0,
    isLate: Boolean(item.isLate),
    submittedAt: stringValue('submittedAt'),
    status:
      item.status === 'reviewed' || item.status === 'superseded'
        ? item.status
        : 'pending',
  };
}

function GradingPage() {
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const { status: statusParam, courseId: courseIdParam } = Route.useSearch();
  const statusFilter = statusParam ?? 'pending';
  const courseIdFilter = courseIdParam ?? '';
  const [page, setPage] = useState(1);

  const permissionsQuery = useUserPermissions();
  const canReadSubmissions =
    permissionsQuery.data?.hasPermission('submissions.read') ?? false;
  const canReview =
    permissionsQuery.data?.hasPermission('submissions.review') ?? false;

  const courseOptionsQuery = useQuery({
    queryKey: ['admin-grading-course-options'],
    queryFn: () =>
      fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<CourseOption>>(
            pageQuery('/api/admin/courses', { page, pageSize })
          ),
        100
      ),
    enabled: canReadSubmissions,
    retry: false,
  });

  const [activeSubmission, setActiveSubmission] =
    useState<AdminSubmission | null>(null);
  const [reviewsPage, setReviewsPage] = useState(1);
  const [feedbackDoc, setFeedbackDoc] = useState<unknown>(() =>
    emptyAssignmentDoc()
  );
  const [invalidateTarget, setInvalidateTarget] =
    useState<AdminSubmissionReview | null>(null);
  const [invalidationReason, setInvalidationReason] = useState('');

  const queueQuery = useQuery({
    queryKey: ['admin-grading-queue', statusFilter, courseIdFilter, page],
    queryFn: async () => {
      const params = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (courseIdFilter) params.set('courseId', courseIdFilter);
      const result = await apiGet<PageResult<unknown>>(
        `/api/admin/grading?${params}`
      );
      return {
        items: result.items.map(normalizeQueueItem),
        total: result.total,
      };
    },
    enabled: canReadSubmissions,
    placeholderData: keepPreviousData,
    retry: false,
  });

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

  const reviewMutation = useMutation({
    mutationFn: (input: {
      submissionId: string;
      grade: number;
      feedbackDoc: unknown;
    }) =>
      apiPost<AdminSubmissionReview>(
        `/api/admin/submissions/${encodeURIComponent(input.submissionId)}/reviews`,
        { grade: input.grade, feedbackDoc: input.feedbackDoc }
      ),
    onSuccess: () => {
      toast.success('批改已提交');
      reviewForm.reset();
      setFeedbackDoc(emptyAssignmentDoc());
      queryClient.invalidateQueries({
        queryKey: ['admin-reviews', activeSubmission?.id],
      });
      queryClient.invalidateQueries({ queryKey: ['admin-grading-queue'] });
    },
  });

  const invalidateMutation = useMutation({
    mutationFn: (input: { reviewId: string; reason: string }) =>
      apiPost<AdminSubmissionReview>(
        `/api/admin/submission-reviews/${encodeURIComponent(input.reviewId)}/invalidate`,
        { reason: input.reason }
      ),
    onSuccess: () => {
      toast.success('批改已撤回');
      setInvalidateTarget(null);
      setInvalidationReason('');
      queryClient.invalidateQueries({
        queryKey: ['admin-reviews', activeSubmission?.id],
      });
      queryClient.invalidateQueries({ queryKey: ['admin-grading-queue'] });
    },
  });

  const attachmentDownloadMutation = useMutation({
    mutationFn: async (attachment: AdminSubmissionAttachment) => {
      const result = await apiPost<{ downloadUrl: string; expiresAt: string }>(
        `/api/admin/submission-attachments/${encodeURIComponent(attachment.id)}/download-token`
      );
      return result;
    },
    onSuccess: ({ downloadUrl }) => {
      window.location.assign(downloadUrl);
    },
  });

  const detailQuery = useQuery({
    queryKey: ['admin-submission-detail', activeSubmission?.id],
    queryFn: () =>
      apiGet<unknown>(
        `/api/admin/submissions/${encodeURIComponent(activeSubmission!.id)}`
      ),
    enabled: Boolean(activeSubmission),
    retry: false,
  });

  const reviewsQuery = useQuery({
    queryKey: ['admin-reviews', activeSubmission?.id, reviewsPage],
    queryFn: async () => {
      const result = await apiGet<PageResult<unknown>>(
        `/api/admin/submissions/${encodeURIComponent(activeSubmission!.id)}/reviews?page=${reviewsPage}&pageSize=${PAGE_SIZE}`
      );
      return {
        items: result.items.map(normalizeAdminSubmissionReview),
        total: result.total,
      };
    },
    enabled: Boolean(activeSubmission),
    retry: false,
  });

  function openSubmission(item: GradingQueueItem) {
    reviewMutation.reset();
    attachmentDownloadMutation.reset();
    reviewForm.reset();
    setFeedbackDoc(emptyAssignmentDoc());
    setReviewsPage(1);
    setActiveSubmission({
      id: item.id,
      assignmentId: item.assignmentId,
      assignmentVersionId: item.assignmentVersionId,
      courseId: item.courseId,
      userId: item.userId,
      userName: item.userName,
      userEmail: item.userEmail,
      attemptNo: item.attemptNo,
      submittedAt: item.submittedAt,
      contentHtml: '',
      contentDoc: null,
      documentSchemaVersion: null,
      attachments: [],
      isLate: item.isLate,
      status: item.status,
    });
  }

  const hydratedSubmission = detailQuery.data
    ? normalizeAdminSubmission(detailQuery.data)
    : activeSubmission;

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

  function reloadAfterConflict() {
    void detailQuery.refetch();
  }

  if (permissionsQuery.isPending) {
    return (
      <div className="space-y-6 p-6 lg:p-8">
        <AdminLoadingState />
      </div>
    );
  }
  if (!canReadSubmissions) {
    return (
      <div className="space-y-6 p-6 lg:p-8">
        <AdminForbiddenState
          title="无批改查看权限"
          description="当前账号没有查看提交批改的权限。"
        />
      </div>
    );
  }

  const items = queueQuery.data?.items ?? [];
  const total = queueQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 批改"
        title="统一待批改队列"
        description="管理员查看全部课程；教师仅查看自己负责课程的提交。默认按待批改优先、提交时间升序。"
      />

      {!canReview && <AdminReadOnlyNotice resource="批改" />}

      {courseOptionsQuery.isError && (
        <AdminErrorState
          error={courseOptionsQuery.error}
          onRetry={() => courseOptionsQuery.refetch()}
          retrying={courseOptionsQuery.isFetching}
          title="课程筛选加载失败"
          compact
        />
      )}

      {statusFilter === 'pending' && total > 0 ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-amber-300/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <Inbox data-icon="inline-start" />
          当前有 {total} 份提交等待批改。
        </div>
      ) : null}

      <div
        className="flex flex-wrap items-center gap-2"
        role="tablist"
        aria-label="队列筛选"
      >
        {QUEUE_STATUSES.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={statusFilter === value}
            onClick={() => {
              setPage(1);
              void navigate({
                search: {
                  status: value,
                  courseId: courseIdFilter || undefined,
                },
              });
            }}
            className={
              statusFilter === value
                ? 'bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium'
                : 'border-input hover:bg-muted rounded-md border px-3 py-1.5 text-sm'
            }
          >
            {value === 'pending' && '待批改'}
            {value === 'reviewed' && '已批改'}
            {value === 'late' && '迟交'}
            {value === 'superseded' && '已替代'}
          </button>
        ))}
      </div>

      <Select
        value={courseIdFilter || 'all'}
        onValueChange={(value) => {
          setPage(1);
          void navigate({
            search: {
              status: statusParam ?? undefined,
              courseId: value === 'all' ? undefined : (value ?? undefined),
            },
          });
        }}
      >
        <SelectTrigger className="w-full sm:w-72" aria-label="课程筛选">
          <SelectValue placeholder="全部课程" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部课程</SelectItem>
          {courseOptionsQuery.data?.items.map((course) => (
            <SelectItem key={course.id} value={course.id}>
              {course.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {queueQuery.isPending && <AdminLoadingState label="正在加载队列" />}
      {queueQuery.isError && (
        <AdminErrorState
          error={queueQuery.error}
          onRetry={() => queueQuery.refetch()}
          retrying={queueQuery.isFetching}
        />
      )}
      {queueQuery.isSuccess && items.length === 0 ? (
        <div className="text-muted-foreground rounded-md border border-dashed p-10 text-center text-sm">
          当前筛选下没有提交。
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => openSubmission(item)}
            className="hover:bg-muted/60 focus-visible:ring-ring rounded-md border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words">
                    {item.assignmentName}
                  </span>
                  <Badge variant="outline">{item.courseTitle}</Badge>
                  {statusBadge(item.status)}
                  {item.isLate && <Badge variant="destructive">迟交</Badge>}
                </div>
                <p className="text-muted-foreground mt-1 text-sm">
                  {item.userName || item.userEmail || '未命名用户'}
                  {item.userName && item.userEmail
                    ? ` · ${item.userEmail}`
                    : ''}{' '}
                  · 第 {item.attemptNo} 次提交 · {formatDate(item.submittedAt)}
                </p>
              </div>
              <span className="text-muted-foreground shrink-0 text-xs">
                查看 / 批改 →
              </span>
            </div>
          </button>
        ))}
      </div>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || queueQuery.isFetching}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            上一页
          </Button>
          <span className="text-muted-foreground text-sm">
            第 {page} / {totalPages} 页 · 共 {total} 条
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages || queueQuery.isFetching}
            onClick={() =>
              setPage((current) => Math.min(totalPages, current + 1))
            }
          >
            下一页
          </Button>
        </div>
      ) : null}

      <GradingReviewDialog
        activeSubmission={hydratedSubmission}
        onOpenChange={(open) => {
          if (!open) closeSubmissionDialog();
        }}
        onClose={closeSubmissionDialog}
        canReview={canReview}
        reviewForm={reviewForm}
        reviewMutation={reviewMutation}
        onRetryReview={() =>
          reviewMutation.mutate(reviewMutation.variables as never)
        }
        onReloadReviewConflict={reloadAfterConflict}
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

      <GradingInvalidateDialog
        invalidateTarget={invalidateTarget}
        onClose={closeInvalidateDialog}
        invalidationReason={invalidationReason}
        setInvalidationReason={setInvalidationReason}
        onSubmit={submitInvalidate}
        mutation={invalidateMutation}
        onRetry={() =>
          invalidateMutation.mutate(invalidateMutation.variables as never)
        }
        onReload={reloadAfterConflict}
      />
    </div>
  );
}

export const Route = createFileRoute('/admin/grading')({
  validateSearch: searchSchema,
  component: GradingPage,
});
