import { useMemo, type Dispatch, type SetStateAction } from 'react';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  MessageSquare,
  Plus,
  Undo2,
} from 'lucide-react';

import {
  AdminEmptyState,
  AdminErrorState,
  AdminForbiddenState,
} from '@/components/admin/admin-state';
import {
  AssignmentDocEditor,
  assignmentDocHasText,
} from '@/components/assignment-doc-editor';
import type { AssignmentEditorMediaContext } from '@/components/editor/assignment-editor';
import { ReadonlyDoc } from '@/components/editor/readonly-doc';
import { TextField } from '@/components/form-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

import type {
  AdminSubmission,
  AdminSubmissionAttachment,
  AdminSubmissionReview,
} from './-course-types';
import {
  formatDate,
  gradeLabel,
  gradeVariant,
  MutationFeedback,
  PAGE_SIZE,
  statusBadge,
  type GradingReviewForm,
} from './-grading-shared';
import { formatMediaBytes } from './-media-types';

export function GradingReviewDialog({
  activeSubmission,
  onOpenChange,
  onClose,
  canReview,
  reviewForm,
  reviewMutation,
  onRetryReview,
  onReloadReviewConflict,
  attachmentDownloadMutation,
  onRetryAttachmentDownload,
  reviewsQuery,
  reviewsPage,
  setReviewsPage,
  feedbackDoc,
  setFeedbackDoc,
  invalidatePending,
  onOpenInvalidateDialog,
}: {
  activeSubmission: AdminSubmission | null;
  onOpenChange: (open: boolean) => void;
  onClose: () => void;
  canReview: boolean;
  reviewForm: GradingReviewForm;
  reviewMutation: UseMutationResult<
    AdminSubmissionReview,
    Error,
    { submissionId: string; grade: number; feedbackDoc: unknown }
  >;
  onRetryReview: () => void;
  onReloadReviewConflict: () => void;
  attachmentDownloadMutation: UseMutationResult<
    { downloadUrl: string; expiresAt: string },
    Error,
    AdminSubmissionAttachment
  >;
  onRetryAttachmentDownload: () => void;
  reviewsQuery: UseQueryResult<{
    items: AdminSubmissionReview[];
    total: number;
  }>;
  reviewsPage: number;
  setReviewsPage: Dispatch<SetStateAction<number>>;
  feedbackDoc: unknown;
  setFeedbackDoc: Dispatch<SetStateAction<unknown>>;
  invalidatePending: boolean;
  onOpenInvalidateDialog: (review: AdminSubmissionReview) => void;
}) {
  const submissionMedia = useMemo<AssignmentEditorMediaContext | null>(() => {
    if (!activeSubmission?.courseId || !activeSubmission.assignmentId) {
      return null;
    }
    const { courseId, assignmentId } = activeSubmission;
    return {
      scope: { scope: 'admin', courseId, assignmentId },
      assignmentId,
      getMediaUrl: async (assetId, disposition = 'inline') => {
        const { apiPost } = await import('@/lib/api-client');
        const result = await apiPost<{ url: string }>(
          `/api/admin/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/media/${encodeURIComponent(assetId)}/access`,
          { disposition }
        );
        return result.url;
      },
    };
  }, [activeSubmission?.courseId, activeSubmission?.assignmentId]);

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
                      onClick={() => onOpenInvalidateDialog(review)}
                      disabled={invalidatePending}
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

  return (
    <Dialog open={Boolean(activeSubmission)} onOpenChange={onOpenChange}>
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
                {activeSubmission.courseId &&
                activeSubmission.assignmentId &&
                activeSubmission.assignmentVersionId ? (
                  <a
                    href={`/admin/courses/${encodeURIComponent(activeSubmission.courseId)}/assignments/${encodeURIComponent(activeSubmission.assignmentId)}/versions/${encodeURIComponent(activeSubmission.assignmentVersionId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                  >
                    <ExternalLink className="size-3" />
                    查看原作业
                  </a>
                ) : null}
              </div>
              {activeSubmission.contentDoc ? (
                <ReadonlyDoc
                  doc={activeSubmission.contentDoc}
                  media={submissionMedia}
                />
              ) : (
                <p className="text-muted-foreground text-sm leading-6 break-words whitespace-pre-wrap">
                  {activeSubmission.contentHtml || '无文本内容'}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-medium">提交附件</h3>
              {attachmentDownloadMutation.error && (
                <AdminErrorState
                  error={attachmentDownloadMutation.error}
                  onRetry={onRetryAttachmentDownload}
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
                onRetry={onRetryReview}
                onReload={onReloadReviewConflict}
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
                  onClick={onClose}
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
  );
}

export function GradingInvalidateDialog({
  invalidateTarget,
  onClose,
  invalidationReason,
  setInvalidationReason,
  onSubmit,
  mutation,
  onRetry,
  onReload,
}: {
  invalidateTarget: AdminSubmissionReview | null;
  onClose: () => void;
  invalidationReason: string;
  setInvalidationReason: Dispatch<SetStateAction<string>>;
  onSubmit: () => void;
  mutation: UseMutationResult<
    AdminSubmissionReview,
    Error,
    { reviewId: string; reason: string }
  >;
  onRetry: () => void;
  onReload: () => void;
}) {
  return (
    <Dialog
      open={Boolean(invalidateTarget)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>撤回批改</DialogTitle>
          <DialogDescription>
            撤回后该批改记录保留在历史中并标记为已撤回，需填写撤回原因。
          </DialogDescription>
        </DialogHeader>
        {mutation.error && (
          <MutationFeedback
            error={mutation.error}
            onRetry={onRetry}
            onReload={onReload}
            retrying={mutation.isPending}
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
            disabled={mutation.isPending}
          />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            取消
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={onSubmit}
            disabled={mutation.isPending || !invalidationReason.trim()}
          >
            <Undo2 className="size-4" />
            {mutation.isPending ? '撤回中' : '确认撤回'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
