import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  ChevronDown,
  Download,
  File,
  LoaderCircle,
  Paperclip,
  Send,
  X,
} from 'lucide-react';
import { z } from 'zod';

import { ApiError, apiGet, apiPost, type PageResult } from '@/lib/api-client';
import {
  formatChinaDate,
  validateSubmissionFiles,
  type AssignmentSubmission,
  type LearnerAssignment,
  type LearnerAssignmentAttachment,
  type SubmissionAttachment,
  type SubmissionReview,
  type UploadedAttachment,
} from '@/lib/learner-academy';

import {
  LearnerLoading,
  LearnerQueryError,
  RefreshNotice,
} from './query-state';
import { RestrictedDoc } from './restricted-doc';

const submissionSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, '请填写作业内容')
    .max(200_000, '作业内容过长'),
});

type UploadItem = {
  localId: string;
  file: File;
  status: 'uploading' | 'ready' | 'error';
  asset?: UploadedAttachment;
  message?: string;
};

export function AssignmentWorkspace({
  assignmentId,
  assignment,
  historical = false,
  readOnly = false,
}: {
  assignmentId: string;
  assignment?: LearnerAssignment | null;
  historical?: boolean;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [uploadError, setUploadError] = useState('');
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

  const submitMutation = useMutation({
    mutationFn: (values: {
      contentHtml: string;
      attachmentAssetIds: string[];
      expectedAssignmentVersionId: string;
    }) =>
      apiPost<AssignmentSubmission>(
        `/api/me/assignments/${assignmentId}/submissions`,
        values
      ),
    onSuccess: (submission) => {
      setLastSubmitted(submission);
      setUploads([]);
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
        setSubmitError('作业已更新，请刷新后重新提交。当前输入和附件已保留。');
        queryClient.invalidateQueries({ queryKey: ['learner-assignment'] });
        queryClient.invalidateQueries({ queryKey: ['learner-lesson'] });
        return;
      }
      setSubmitError(error.message);
    },
  });

  const form = useForm({
    defaultValues: { content: '' },
    validators: { onSubmit: submissionSchema },
    onSubmit: async ({ value, formApi }) => {
      setSubmitError('');
      if (!assignment?.versionId) {
        setSubmitError('作业版本尚未加载，请刷新后重试。');
        return;
      }
      const readyUploads = uploads.filter(
        (item) => item.status === 'ready' && item.asset
      );
      try {
        await submitMutation.mutateAsync({
          contentHtml: `<p>${escapeHtml(value.content).replaceAll('\n', '<br>')}</p>`,
          attachmentAssetIds: readyUploads.map((item) => item.asset!.id),
          expectedAssignmentVersionId: assignment.versionId,
        });
        formApi.reset();
      } catch {
        // Mutation state owns the visible error; form and upload state stay intact.
      }
    },
  });

  const addFiles = async (files: File[]) => {
    setUploadError('');
    const combined = [...uploads.map((item) => item.file), ...files];
    const validation = validateSubmissionFiles(combined);
    if (validation) {
      setUploadError(
        fileValidationMessage(validation.code, validation.fileName)
      );
      return;
    }

    for (const file of files) {
      const localId = crypto.randomUUID();
      setUploads((current) => [
        ...current,
        { localId, file, status: 'uploading' },
      ]);
      const body = new FormData();
      body.append('file', file);
      try {
        const asset = await apiPost<UploadedAttachment>(
          '/api/me/attachments',
          body,
          {
            headers: { 'Idempotency-Key': crypto.randomUUID() },
          }
        );
        setUploads((current) =>
          current.map((item) =>
            item.localId === localId
              ? { ...item, status: 'ready', asset }
              : item
          )
        );
      } catch (error) {
        setUploads((current) =>
          current.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: 'error',
                  message: error instanceof Error ? error.message : '上传失败',
                }
              : item
          )
        );
      }
    }
  };

  return (
    <section aria-labelledby="assignment-title" className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#f59e0b]">作业</p>
          <h2
            id="assignment-title"
            className="mt-2 text-xl font-semibold break-words text-white"
          >
            {assignment?.name || '作业提交'}
          </h2>
        </div>
        {submissionsQuery.isFetching && submissionsQuery.data ? (
          <RefreshNotice />
        ) : null}
      </div>

      {assignment?.contentDoc ? (
        <RestrictedDoc
          doc={assignment.contentDoc}
          className="mt-4 text-sm text-white/65"
        />
      ) : assignment?.contentText ? (
        <p className="mt-4 text-sm leading-7 break-words whitespace-pre-wrap text-white/60">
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

      {readOnly ? (
        <div className="mt-6 border border-white/10 bg-white/[0.025] p-4 text-sm leading-6 text-white/48">
          管理员预览模式（只读）：不发起作业提交、附件上传或下载授权。
        </div>
      ) : accessEnded ? (
        <div className="mt-6 border border-[#f59e0b]/25 bg-[#f59e0b]/7 p-4 text-sm leading-6 text-white/65">
          课程访问资格已结束。你可查看历史提交和批改，但不能新建提交。
        </div>
      ) : (
        <form
          className="mt-6 border border-white/10 bg-white/[0.025] p-4 sm:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            form.handleSubmit();
          }}
        >
          <form.Field name="content">
            {(field) => {
              const error = field.state.meta.isTouched
                ? field.state.meta.errors[0]
                : null;
              const errorText =
                typeof error === 'string'
                  ? error
                  : error && typeof error === 'object' && 'message' in error
                    ? String(error.message)
                    : '';
              return (
                <label className="block text-sm font-medium text-white">
                  提交正文
                  <textarea
                    name={field.name}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    rows={8}
                    aria-invalid={Boolean(errorText)}
                    aria-describedby={
                      errorText ? 'assignment-content-error' : undefined
                    }
                    className="mt-2 w-full resize-y border border-white/12 bg-[#0c0913] p-3 text-sm leading-6 text-white outline-none placeholder:text-white/25 focus:border-[#a7a9ff]"
                    placeholder="写下你的思路、完成过程和结果…"
                  />
                  <span className="mt-1 flex justify-between gap-3 text-xs text-white/35">
                    <span
                      id="assignment-content-error"
                      className="text-[#ffabb6]"
                    >
                      {errorText}
                    </span>
                    <span>{field.state.value.length.toLocaleString()} 字</span>
                  </span>
                </label>
              );
            }}
          </form.Field>

          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-white/14 px-3 text-sm font-semibold text-white hover:bg-white/6">
                <Paperclip className="size-4" />
                添加附件
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,video/mp4,video/webm"
                  className="sr-only"
                  onChange={(event) => {
                    void addFiles(Array.from(event.target.files ?? []));
                    event.target.value = '';
                  }}
                />
              </label>
              <span className="text-xs text-white/35">
                最多 5 个，单个 50 MB，总计 200 MB
              </span>
            </div>
            {uploadError ? (
              <p
                role="alert"
                className="mt-2 text-sm break-words text-[#ffabb6]"
              >
                {uploadError}
              </p>
            ) : null}
            {uploads.length ? (
              <ul className="mt-3 space-y-2">
                {uploads.map((item) => (
                  <li
                    key={item.localId}
                    className="flex min-w-0 items-center gap-3 border border-white/8 px-3 py-2 text-sm"
                  >
                    {item.status === 'uploading' ? (
                      <LoaderCircle className="size-4 shrink-0 animate-spin" />
                    ) : (
                      <File className="size-4 shrink-0 text-[#a7a9ff]" />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {item.file.name}
                    </span>
                    <span
                      className={
                        item.status === 'error'
                          ? 'text-[#ffabb6]'
                          : 'text-white/35'
                      }
                    >
                      {item.status === 'uploading'
                        ? '上传中'
                        : item.status === 'ready'
                          ? '已就绪'
                          : item.message || '上传失败'}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除 ${item.file.name}`}
                      title="移除附件"
                      onClick={() =>
                        setUploads((current) =>
                          current.filter(
                            (upload) => upload.localId !== item.localId
                          )
                        )
                      }
                    >
                      <X className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {submitError ? (
            <p role="alert" className="mt-4 text-sm break-words text-[#ffabb6]">
              {submitError}
            </p>
          ) : null}
          <form.Subscribe
            selector={(state) => [state.isSubmitting, state.canSubmit] as const}
          >
            {([isSubmitting, canSubmit]) => (
              <button
                type="submit"
                disabled={
                  !assignment ||
                  isSubmitting ||
                  submitMutation.isPending ||
                  !canSubmit ||
                  uploads.some((item) => item.status === 'uploading')
                }
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-[#09060e] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSubmitting || submitMutation.isPending ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                提交作业
              </button>
            )}
          </form.Subscribe>
        </form>
      )}

      {lastSubmitted ? (
        <div
          role="status"
          className="mt-4 border border-[#1a976f]/30 bg-[#1a976f]/8 p-4 text-sm text-white/70"
        >
          第 {lastSubmitted.attemptNo} 次提交已保存。
        </div>
      ) : null}

      <div className="mt-8 border-t border-white/10 pt-6">
        <h3 className="text-base font-semibold text-white">提交历史</h3>
        {submissionsQuery.isPending ? (
          <div className="mt-4">
            <LearnerLoading label="正在加载提交历史" compact />
          </div>
        ) : null}
        {submissionsQuery.isError && !accessEnded ? (
          <div className="mt-4">
            <LearnerQueryError
              error={submissionsQuery.error}
              onRetry={() => submissionsQuery.refetch()}
              compact
            />
          </div>
        ) : null}
        {submissionsQuery.data?.items.length === 0 ? (
          <p className="mt-4 border border-dashed border-white/10 p-5 text-sm text-white/42">
            还没有提交记录。
          </p>
        ) : null}
        <div className="mt-4 space-y-3">
          {submissionsQuery.data?.items.map((submission) => (
            <SubmissionItem
              key={submission.id}
              submission={submission}
              readOnly={readOnly}
            />
          ))}
        </div>
        {(submissionsQuery.data?.total ?? 0) > 10 ? (
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              className="min-h-9 border border-white/10 px-3 text-sm disabled:opacity-35"
            >
              上一页
            </button>
            <span className="text-xs text-white/40">第 {page} 页</span>
            <button
              type="button"
              disabled={page * 10 >= (submissionsQuery.data?.total ?? 0)}
              onClick={() => setPage((value) => value + 1)}
              className="min-h-9 border border-white/10 px-3 text-sm disabled:opacity-35"
            >
              下一页
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SubmissionItem({
  submission,
  readOnly = false,
}: {
  submission: AssignmentSubmission;
  readOnly?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const reviewsQuery = useQuery({
    queryKey: ['learner-submission-reviews', submission.id],
    queryFn: () =>
      apiGet<PageResult<SubmissionReview>>(
        `/api/me/submissions/${submission.id}/reviews?page=1&pageSize=20`
      ),
    enabled: expanded,
    retry: false,
  });

  return (
    <article className="border border-white/10 bg-white/[0.025] p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-white">
          第 {submission.attemptNo} 次提交
        </h4>
        <time className="text-xs text-white/38">
          {formatChinaDate(submission.submittedAt)}
        </time>
      </header>
      <div
        className="mt-3 line-clamp-4 text-sm leading-6 break-words text-white/58"
        dangerouslySetInnerHTML={{ __html: submission.contentHtml }}
      />
      {submission.attachments.length && !readOnly ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {submission.attachments.map((attachment) => (
            <li key={attachment.id}>
              <AttachmentDownload attachment={attachment} />
            </li>
          ))}
        </ul>
      ) : null}
      {submission.latestReview ? (
        <ReviewCard review={submission.latestReview} latest />
      ) : null}
      <button
        type="button"
        aria-expanded={expanded}
        className="mt-4 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-[#a7a9ff]"
        onClick={() => setExpanded((value) => !value)}
      >
        <ChevronDown
          className={`size-4 transition ${expanded ? 'rotate-180' : ''}`}
        />
        {expanded ? '收起批改历史' : '展开批改历史'}
      </button>
      {expanded ? (
        <div className="mt-3">
          {reviewsQuery.isPending ? (
            <LearnerLoading label="正在加载批改" compact />
          ) : null}
          {reviewsQuery.error instanceof ApiError &&
          reviewsQuery.error.status === 404 ? (
            <p
              role="status"
              className="border border-dashed border-white/10 p-4 text-sm text-white/45"
            >
              批改历史接口正在接入，最新有效批改仍可在上方查看。
            </p>
          ) : reviewsQuery.isError ? (
            <LearnerQueryError
              error={reviewsQuery.error}
              onRetry={() => reviewsQuery.refetch()}
              compact
            />
          ) : null}
          <div className="space-y-2">
            {reviewsQuery.data?.items.map((review) => (
              <ReviewCard key={review.id} review={review} />
            ))}
          </div>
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
      className={`mt-3 border p-3 ${review.invalidatedAt ? 'border-white/8 bg-white/[0.02] opacity-65' : 'border-[#6366f1]/25 bg-[#6366f1]/8'}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong className="text-white">
          {latest ? '最新批改' : '批改记录'}
          {review.grade === null ? '' : ` · ${review.grade} 分`}
        </strong>
        {review.invalidatedAt ? (
          <span className="border border-white/12 px-1.5 py-0.5 text-white/55">
            已失效
          </span>
        ) : (
          <span className="text-[#a7a9ff]">当前有效</span>
        )}
        <time className="ml-auto text-white/35">
          {formatChinaDate(review.createdAt)}
        </time>
      </div>
      {review.feedbackDoc ? (
        <RestrictedDoc
          doc={review.feedbackDoc}
          allowStrike={false}
          className="mt-2 text-sm text-white/62"
        />
      ) : (
        <p className="mt-2 text-sm leading-6 break-words whitespace-pre-wrap text-white/62">
          {review.feedback}
        </p>
      )}
      <p className="mt-2 text-xs text-white/35">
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
      className="inline-flex min-h-9 max-w-full items-center gap-1.5 border border-white/10 px-2.5 text-xs text-white/60 hover:text-white"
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
      className="inline-flex min-h-8 max-w-full items-center gap-1.5 border border-white/10 px-2 text-xs text-white/60 hover:text-white"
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

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function fileValidationMessage(
  code: NonNullable<ReturnType<typeof validateSubmissionFiles>>['code'],
  fileName?: string
) {
  if (code === 'too-many') return '每次提交最多选择 5 个附件。';
  if (code === 'file-too-large')
    return `${fileName || '文件'} 超过单文件 50 MB 限制。`;
  if (code === 'total-too-large')
    return '本次提交的附件总大小不能超过 200 MB。';
  return `${fileName || '文件'} 格式不支持，请使用 JPEG、PNG、GIF、WebP、PDF、MP4 或 WebM。`;
}
