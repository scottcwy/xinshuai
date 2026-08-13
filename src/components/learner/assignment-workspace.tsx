import { useMemo, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ChevronDown, Download, LoaderCircle, Send } from 'lucide-react';

import { ApiError, apiGet, apiPost, type PageResult } from '@/lib/api-client';
import {
  formatChinaDate,
  type AssignmentSubmission,
  type LearnerAssignment,
  type LearnerAssignmentAttachment,
  type SubmissionAttachment,
  type SubmissionReview,
} from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';
import {
  AssignmentEditor,
  buildDefaultMediaContext,
  editorDocHasText,
} from '@/components/editor/assignment-editor';
import { ASSIGNMENT_DOC_SCHEMA_VERSION } from '@/components/editor/media-upload';
import { ReadonlyDoc } from '@/components/editor/readonly-doc';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import {
  LearnerLoading,
  LearnerQueryError,
  RefreshNotice,
} from './query-state';
import { RestrictedDoc } from './restricted-doc';

export function AssignmentWorkspace({
  assignmentId,
  assignment,
  courseVersionId,
  lessonId,
  historical = false,
  readOnly = false,
  readOnlyMessage,
}: {
  assignmentId: string;
  assignment?: LearnerAssignment | null;
  courseVersionId: string;
  lessonId: string;
  historical?: boolean;
  readOnly?: boolean;
  readOnlyMessage?: string;
}) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [editorRevision, setEditorRevision] = useState(0);
  const [doc, setDoc] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [mediaSummary, setMediaSummary] = useState<{
    pending: number;
    failed: number;
  }>({ pending: 0, failed: 0 });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [lastSubmitted, setLastSubmitted] =
    useState<AssignmentSubmission | null>(null);

  const submissionsQuery = useQuery({
    queryKey: ['learner-assignment-submissions', assignmentId, page],
    queryFn: () =>
      apiGet<PageResult<AssignmentSubmission>>(
        `/api/me/assignments/${assignmentId}/submissions?page=${page}&pageSize=10`
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const accessEnded =
    historical ||
    (submissionsQuery.error instanceof ApiError &&
      submissionsQuery.error.code === 'COURSE_ACCESS_REQUIRED');

  const mediaContext = useMemo(
    () =>
      buildDefaultMediaContext(
        { scope: 'learner', assignmentId },
        assignmentId
      ),
    [assignmentId]
  );

  const submitMutation = useMutation({
    mutationFn: (values: {
      contentDoc: unknown;
      expectedAssignmentVersionId: string;
      courseVersionId: string;
      lessonId: string;
      documentSchemaVersion: number;
    }) =>
      apiPost<AssignmentSubmission>(
        `/api/me/assignments/${assignmentId}/submissions`,
        values
      ),
    onSuccess: (submission) => {
      setLastSubmitted(submission);
      setDoc(null);
      setEditorRevision((current) => current + 1);
      setSubmitError('');
      queryClient.invalidateQueries({
        queryKey: ['learner-assignment-submissions', assignmentId],
      });
    },
    onError: (error: Error) => {
      if (
        error instanceof ApiError &&
        error.code === 'ASSIGNMENT_VERSION_CHANGED'
      ) {
        setSubmitError('作业已更新，请刷新后重新提交。当前输入和上传已保留。');
        queryClient.invalidateQueries({ queryKey: ['learner-assignment'] });
        queryClient.invalidateQueries({ queryKey: ['learner-lesson'] });
        return;
      }
      setSubmitError(error.message);
    },
  });

  function buildSubmission() {
    if (!assignment?.versionId) {
      setSubmitError('作业版本尚未加载，请刷新后重试。');
      return null;
    }
    if (!doc || !editorDocHasText(doc)) {
      setSubmitError('请先填写提交正文。');
      return null;
    }
    if (busy) {
      setSubmitError('仍有媒体上传未完成，请等待或取消后重试。');
      return null;
    }
    return {
      contentDoc: doc,
      expectedAssignmentVersionId: assignment.versionId,
      courseVersionId,
      lessonId,
      documentSchemaVersion: ASSIGNMENT_DOC_SCHEMA_VERSION,
    };
  }

  /** R9：提交前先做本地校验，通过后弹二次确认。 */
  function requestSubmit() {
    setSubmitError('');
    if (buildSubmission()) {
      setConfirmOpen(true);
    }
  }

  /** R9：确认弹窗内确认后真正提交（重新校验，防止弹窗期间状态变化）。 */
  function confirmSubmit() {
    setConfirmOpen(false);
    setSubmitError('');
    const values = buildSubmission();
    if (values) {
      submitMutation.mutate(values);
    }
  }

  return (
    <section aria-labelledby="assignment-title" className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--learner-accent)]">
            作业
          </p>
          <h2
            id="assignment-title"
            className="mt-2 text-xl font-semibold break-words text-[var(--learner-ink)]"
          >
            {assignment?.name || '作业提交'}
          </h2>
        </div>
        {submissionsQuery.isFetching && submissionsQuery.data ? (
          <RefreshNotice />
        ) : null}
      </div>

      {assignment?.contentDoc ? (
        <ReadonlyDoc
          doc={assignment.contentDoc}
          media={mediaContext}
          className="learner-page__rich-doc mt-4 text-sm"
        />
      ) : assignment?.contentText ? (
        <p className="learner-page__reading-copy mt-4 break-words whitespace-pre-wrap">
          {assignment.contentText}
        </p>
      ) : null}

      {assignment?.attachments.length && !readOnly ? (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="作业附件">
          {assignment.attachments.map((attachment) => (
            <li key={attachment.id}>
              <AssignmentAttachmentAccess attachment={attachment} />
            </li>
          ))}
        </ul>
      ) : null}

      {assignment &&
      !readOnly &&
      (assignment.availableFrom ||
        assignment.dueAt ||
        assignment.maxAttempts != null) ? (
        <dl className="learner-page__surface-muted mt-4 flex flex-wrap gap-x-6 gap-y-1 p-3 text-xs leading-5 text-[var(--learner-body)]">
          {assignment.availableFrom ? (
            <div>
              <dt className="inline font-medium text-[var(--learner-ink)]">
                开放：
              </dt>
              <dd className="inline">
                {formatChinaDate(assignment.availableFrom)}
              </dd>
            </div>
          ) : null}
          {assignment.dueAt ? (
            <div>
              <dt className="inline font-medium text-[var(--learner-ink)]">
                截止：
              </dt>
              <dd className="inline">{formatChinaDate(assignment.dueAt)}</dd>
            </div>
          ) : null}
          <div>
            <dt className="inline font-medium text-[var(--learner-ink)]">
              剩余提交次数：
            </dt>
            <dd className="inline">
              {assignment.maxAttempts == null
                ? '不限'
                : `${Math.max(0, assignment.maxAttempts - (submissionsQuery.data?.total ?? 0))} 次`}
            </dd>
          </div>
        </dl>
      ) : null}

      {readOnly ? (
        <div className="learner-page__surface-muted mt-6 p-4 text-sm leading-6 text-[var(--learner-body)]">
          {readOnlyMessage ||
            '管理员预览模式（只读）：不发起作业提交、附件上传或下载授权。'}
        </div>
      ) : accessEnded ? (
        <div className="learner-page__warning mt-6 p-4 text-sm leading-6 text-[var(--learner-body)]">
          课程访问资格已结束。你可查看历史提交和批改，但不能新建提交。
        </div>
      ) : (
        <form
          className="learner-page__surface-muted mt-6 p-4 sm:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            requestSubmit();
          }}
        >
          <label className="block text-sm font-medium text-[var(--learner-ink)]">
            提交正文
            <span className="ml-2 text-xs text-[var(--learner-muted)]">
              支持表格、图片、视频（直传）和附件；图片/视频/附件合计最多 100
              个、合计 ≤1 GB。提交后不可修改或撤回。
            </span>
          </label>
          <div className="mt-2">
            <AssignmentEditor
              key={editorRevision}
              scene="learner-submission"
              value={doc}
              onChange={setDoc}
              placeholder="输入你的回答…"
              media={mediaContext}
              onBusyChange={setBusy}
              onMediaSummaryChange={setMediaSummary}
              disabled={submitMutation.isPending}
            />
          </div>
          {submitError ? (
            <p role="alert" className="mt-3 text-sm text-[#f87171]">
              {submitError}
            </p>
          ) : null}
          <div className="mt-4 flex items-center gap-3">
            <button
              type="submit"
              disabled={
                submitMutation.isPending ||
                busy ||
                !doc ||
                !editorDocHasText(doc)
              }
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[var(--learner-accent-strong)] px-5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--learner-accent-strong-hover)] disabled:pointer-events-none disabled:opacity-50"
            >
              {submitMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              {submitMutation.isPending ? '提交中' : '提交作业'}
            </button>
            {mediaSummary.failed > 0 ? (
              <span
                role="alert"
                className="text-sm text-[var(--learner-muted)]"
              >
                {m['learner.assignment.media_failed']({
                  count: mediaSummary.failed,
                })}
              </span>
            ) : mediaSummary.pending > 0 ? (
              <span className="text-sm text-[var(--learner-muted)]">
                {m['learner.assignment.media_pending']({
                  count: mediaSummary.pending,
                })}
              </span>
            ) : !doc || !editorDocHasText(doc) ? (
              <span className="text-sm text-[var(--learner-muted)]">
                {m['learner.assignment.empty_body_hint']()}
              </span>
            ) : null}
          </div>
        </form>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="learner-dialog">
          <DialogHeader>
            <DialogTitle>{m['learner.assignment.confirm_title']()}</DialogTitle>
            <DialogDescription>
              {m['learner.assignment.confirm_description']()}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--learner-border)] px-4 text-sm text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)]"
            >
              {m['learner.assignment.confirm_cancel']()}
            </button>
            <button
              type="button"
              onClick={confirmSubmit}
              disabled={submitMutation.isPending}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-[var(--learner-accent-strong)] px-4 text-sm font-semibold text-[var(--primary-foreground)] hover:bg-[var(--learner-accent-strong-hover)] disabled:pointer-events-none disabled:opacity-50"
            >
              {submitMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              {m['learner.assignment.confirm_submit']()}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SubmissionHistory
        assignmentId={assignmentId}
        page={page}
        setPage={setPage}
        query={submissionsQuery}
        lastSubmitted={lastSubmitted}
        mediaContext={mediaContext}
        readOnly={readOnly}
      />
    </section>
  );
}

function SubmissionHistory({
  assignmentId,
  page,
  setPage,
  query,
  lastSubmitted,
  mediaContext,
  readOnly = false,
}: {
  assignmentId: string;
  page: number;
  setPage: (page: number) => void;
  query: ReturnType<typeof useQuery<PageResult<AssignmentSubmission>>>;
  lastSubmitted: AssignmentSubmission | null;
  mediaContext: ReturnType<typeof buildDefaultMediaContext>;
  readOnly?: boolean;
}) {
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 10));
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="mt-10">
      <h3 className="text-base font-semibold text-[var(--learner-ink)]">
        提交历史
      </h3>
      {query.isPending ? (
        <LearnerLoading label="正在加载提交历史" compact />
      ) : null}
      {query.isError && !accessEndedQuery(query) ? (
        <LearnerQueryError
          error={query.error}
          onRetry={() => query.refetch()}
          compact
        />
      ) : null}
      {items.length === 0 && !query.isPending ? (
        <p className="mt-3 text-sm text-[var(--learner-muted)]">
          还没有提交记录。
        </p>
      ) : null}
      <div className="mt-3 space-y-3">
        {items.map((submission) => (
          <SubmissionCard
            key={submission.id}
            submission={submission}
            expanded={expandedId === submission.id}
            onToggle={() =>
              setExpandedId((current) =>
                current === submission.id ? null : submission.id
              )
            }
            mediaContext={mediaContext}
            readOnly={readOnly}
          />
        ))}
      </div>
      {totalPages > 1 ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-[var(--learner-muted)]">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="border border-[var(--learner-border)] px-2.5 py-1 hover:bg-[var(--learner-surface-raised)] disabled:opacity-40"
          >
            上一页
          </button>
          <span>
            第 {page} / {totalPages} 页
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
            className="border border-[var(--learner-border)] px-2.5 py-1 hover:bg-[var(--learner-surface-raised)] disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      ) : null}
    </div>
  );
}

function accessEndedQuery(
  query: ReturnType<typeof useQuery<PageResult<AssignmentSubmission>>>
) {
  return (
    query.error instanceof ApiError &&
    query.error.code === 'COURSE_ACCESS_REQUIRED'
  );
}

function SubmissionCard({
  submission,
  expanded,
  onToggle,
  mediaContext,
  readOnly = false,
}: {
  submission: AssignmentSubmission;
  expanded: boolean;
  onToggle: () => void;
  mediaContext: ReturnType<typeof buildDefaultMediaContext>;
  readOnly?: boolean;
}) {
  return (
    <article className="learner-page__surface-muted p-4">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-2 text-left text-sm text-[var(--learner-ink)]"
      >
        <span className="font-medium">第 {submission.attemptNo} 次提交</span>
        {submission.isLate ? (
          <span className="border border-[var(--learner-border)] bg-[var(--learner-surface-muted)] px-1.5 py-0.5 text-xs text-[var(--learner-accent)]">
            迟交
          </span>
        ) : null}
        <time className="text-[var(--learner-muted)]">
          {formatChinaDate(submission.submittedAt)}
        </time>
        <ChevronDown
          className={`ml-auto size-4 text-[var(--learner-muted)] transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded ? (
        <div className="mt-3 space-y-3">
          {submission.contentDoc ? (
            <ReadonlyDoc
              doc={submission.contentDoc}
              media={mediaContext}
              className="learner-page__rich-doc text-sm"
            />
          ) : (
            <p className="learner-page__reading-copy text-sm break-words whitespace-pre-wrap">
              {submission.contentHtml}
            </p>
          )}
          {submission.attachments.length && !readOnly ? (
            <div className="flex flex-wrap gap-2">
              {submission.attachments.map((attachment) => (
                <AttachmentDownload
                  key={attachment.id}
                  attachment={attachment}
                />
              ))}
            </div>
          ) : null}
          {submission.latestReview ? (
            <ReviewCard review={submission.latestReview} latest />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function ReviewCard({
  review,
  latest = false,
}: {
  review: SubmissionReview;
  latest?: boolean;
}) {
  return (
    <div
      className={`mt-3 border p-3 ${review.invalidatedAt ? 'border-[var(--learner-border-subtle)] bg-[var(--learner-surface-muted)] opacity-65' : 'border-[var(--learner-accent)]/30 bg-[var(--learner-review-surface)]'}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong className="text-[var(--learner-ink)]">
          {latest ? '最新批改' : '批改记录'}
          {review.grade === null ? '' : ` · ${review.grade} 分`}
        </strong>
        {review.invalidatedAt ? (
          <span className="border border-[var(--learner-border)] px-1.5 py-0.5 text-[var(--learner-body)]">
            已失效
          </span>
        ) : (
          <span className="text-[var(--learner-link)]">当前有效</span>
        )}
        <time className="ml-auto text-[var(--learner-muted)]">
          {formatChinaDate(review.createdAt)}
        </time>
      </div>
      {review.feedbackDoc ? (
        <RestrictedDoc
          doc={review.feedbackDoc}
          allowStrike={false}
          className="learner-page__rich-doc mt-2 text-sm"
        />
      ) : (
        <p className="learner-page__reading-copy mt-2 text-sm break-words whitespace-pre-wrap">
          {review.feedback}
        </p>
      )}
      <p className="mt-2 text-xs text-[var(--learner-muted)]">
        批改人：{review.reviewerName}
      </p>
    </div>
  );
}

function AssignmentAttachmentAccess({
  attachment,
}: {
  attachment: LearnerAssignmentAttachment;
}) {
  const mutation = useMutation({
    mutationFn: () =>
      apiPost<{ downloadUrl: string; expiresAt: string; type: string }>(
        `/api/me/assignment-version-attachments/${attachment.id}/access`
      ),
    onSuccess: ({ downloadUrl }) => window.location.assign(downloadUrl),
  });
  return (
    <button
      type="button"
      disabled={mutation.isPending}
      onClick={() => mutation.mutate()}
      className="inline-flex min-h-9 max-w-full items-center gap-1.5 border border-[var(--learner-border)] px-2.5 text-xs text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)] hover:text-[var(--learner-ink)]"
    >
      {mutation.isPending ? (
        <LoaderCircle className="size-3 animate-spin" />
      ) : (
        <Download className="size-3" />
      )}
      <span className="max-w-52 truncate">
        {attachment.title ||
          (attachment.type === 'image' ? '图片附件' : '视频附件')}
      </span>
    </button>
  );
}

function AttachmentDownload({
  attachment,
}: {
  attachment: SubmissionAttachment;
}) {
  const mutation = useMutation({
    mutationFn: () =>
      apiPost<{ downloadUrl: string; expiresAt: string }>(
        `/api/me/submission-attachments/${attachment.id}/download-token`
      ),
    onSuccess: ({ downloadUrl }) => window.location.assign(downloadUrl),
  });
  return (
    <button
      type="button"
      disabled={mutation.isPending}
      onClick={() => mutation.mutate()}
      className="inline-flex min-h-8 max-w-full items-center gap-1.5 border border-[var(--learner-border)] px-2 text-xs text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)] hover:text-[var(--learner-ink)]"
    >
      {mutation.isPending ? (
        <LoaderCircle className="size-3 animate-spin" />
      ) : (
        <Download className="size-3" />
      )}
      <span className="max-w-48 truncate">{attachment.originalName}</span>
    </button>
  );
}
