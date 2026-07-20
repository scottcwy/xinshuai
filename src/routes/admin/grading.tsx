import { useMemo, useState } from 'react';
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
  filterAdminAssignmentOptionsByCourse,
  mergeAdminAssignmentOptions,
  normalizeAdminAssignmentOption,
  normalizeAdminCourse,
  normalizeAdminSubmission,
  normalizeAdminSubmissionReview,
  type AdminAssignmentOption,
  type AdminCourse,
  type AdminSubmission,
  type AdminSubmissionAttachment,
  type AdminSubmissionReview,
} from './-course-types';
import { formatMediaBytes } from './-media-types';

const PAGE_SIZE = 20;
const ASSIGNMENT_PAGE_SIZE = 100;

const reviewSchema = z.object({
  grade: z
    .string()
    .trim()
    .regex(/^\d+$/, '评分必须是 0 到 100 的整数')
    .refine((value) => Number(value) >= 0 && Number(value) <= 100, {
      message: '评分必须是 0 到 100 的整数',
    }),
  feedback: z
    .string()
    .trim()
    .min(1, '请输入批改反馈')
    .max(20_000, '反馈内容不能超过 20000 个字符'),
});

type ReviewFormValues = z.infer<typeof reviewSchema>;

const EMPTY_REVIEW_FORM: ReviewFormValues = {
  grade: '',
  feedback: '',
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

function assignmentOptionsFromCourses(
  courses: AdminCourse[],
  assignmentOptions: AdminAssignmentOption[] = []
) {
  const assignmentById = new Map(
    assignmentOptions.map((assignment) => [assignment.id, assignment])
  );
  const options = new Map<string, AdminAssignmentOption>();
  for (const course of courses) {
    for (const chapter of course.chapters) {
      for (const lesson of chapter.lessons) {
        if (!lesson.assignmentId || options.has(lesson.assignmentId)) continue;
        const assignment = assignmentById.get(lesson.assignmentId);
        options.set(lesson.assignmentId, {
          id: lesson.assignmentId,
          name: assignment?.name || `作业 ${lesson.assignmentId}`,
          courseId: course.id,
          courseTitle: course.title || null,
        });
      }
    }
  }
  return [...options.values()];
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
  const isAdmin = permissionsQuery.data?.hasManagementRole('admin') ?? false;
  const isTeacherScopeBlocked =
    !isAdmin && (permissionsQuery.data?.hasManagementRole('teacher') ?? false);
  const canReview =
    permissionsQuery.data?.hasPermission('submissions.review') ?? false;
  const shouldLoadCourseContext =
    canReadSubmissions &&
    (isTeacherScopeBlocked || (isAdmin && canReadCourses));

  // Assignment selector
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<
    string | null
  >(null);

  // Submissions list
  const [submissionsPage, setSubmissionsPage] = useState(1);

  // Review history pagination
  const [reviewsPage, setReviewsPage] = useState(1);

  // Selected submission & review dialog
  const [activeSubmission, setActiveSubmission] =
    useState<AdminSubmission | null>(null);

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
    enabled: shouldLoadCourseContext,
    retry: false,
  });

  const courseStructureQueries = useQuery({
    queryKey: [
      'admin-course-structures-for-grading',
      coursesQuery.data?.items.map((course) => course.id).join(',') ?? '',
    ],
    queryFn: async () => {
      const courses = await Promise.all(
        (coursesQuery.data?.items ?? []).map(async (course) =>
          normalizeAdminCourse(
            await apiGet<unknown>(
              `/api/admin/courses/${encodeURIComponent(course.id)}`
            )
          )
        )
      );
      return courses;
    },
    enabled: shouldLoadCourseContext && coursesQuery.isSuccess,
    retry: false,
  });

  const teacherAssignments = useMemo(
    () => assignmentOptionsFromCourses(courseStructureQueries.data ?? []),
    [courseStructureQueries.data]
  );

  // Assignments query
  const assignmentsQuery = useQuery({
    queryKey: ['admin-assignments-for-grading'],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery('/api/admin/assignments', { page, pageSize })
          ),
        ASSIGNMENT_PAGE_SIZE
      );
      return {
        ...result,
        items: result.items
          .map(normalizeAdminAssignmentOption)
          .filter((item) => item.id),
      };
    },
    enabled: canReadSubmissions && canReadAssignments && isAdmin,
    retry: false,
  });

  // Submissions query — only when an assignment is selected
  const submissionsQuery = useQuery({
    queryKey: ['admin-submissions', selectedAssignmentId, submissionsPage],
    queryFn: async () => {
      const result = await apiGet<PageResult<unknown>>(
        pageQuery(
          `/api/admin/assignments/${encodeURIComponent(selectedAssignmentId!)}/submissions`,
          { page: submissionsPage, pageSize: PAGE_SIZE }
        )
      );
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
      await reviewMutation.mutateAsync({
        submissionId: activeSubmission.id,
        grade: Number(value.grade),
        feedback: value.feedback.trim(),
      });
    },
  });

  // Review mutation
  const reviewMutation = useMutation({
    mutationFn: (input: {
      submissionId: string;
      grade: number;
      feedback: string;
    }) =>
      apiPost<AdminSubmissionReview>(
        `/api/admin/submissions/${encodeURIComponent(input.submissionId)}/reviews`,
        {
          grade: input.grade,
          feedback: input.feedback,
        }
      ),
    onSuccess: () => {
      toast.success('批改已提交');
      reviewForm.reset();
      queryClient.invalidateQueries({
        queryKey: ['admin-reviews', activeSubmission?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ['admin-submissions', selectedAssignmentId, submissionsPage],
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
    setReviewsPage(1);
    setActiveSubmission(submission);
  }

  function closeSubmissionDialog() {
    if (reviewMutation.isPending || attachmentDownloadMutation.isPending)
      return;
    reviewMutation.reset();
    attachmentDownloadMutation.reset();
    reviewForm.reset();
    setReviewsPage(1);
    setActiveSubmission(null);
  }

  function submitReview() {
    if (reviewMutation.isPending || !activeSubmission) return;
    void reviewForm.handleSubmit();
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
        {reviews.map((review) => (
          <div
            key={review.id}
            className="flex items-start gap-3 rounded-md border p-3"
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
                <span className="text-muted-foreground text-xs">
                  {formatDate(review.createdAt)}
                </span>
              </div>
              <p className="text-muted-foreground text-sm leading-6 break-words whitespace-pre-wrap">
                {review.feedback}
              </p>
            </div>
          </div>
        ))}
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

  const assignments = isTeacherScopeBlocked
    ? teacherAssignments
    : mergeAdminAssignmentOptions(
        assignmentsQuery.data?.items ?? [],
        courseStructureQueries.data ?? []
      );
  const visibleAssignments = filterAdminAssignmentOptionsByCourse(
    assignments,
    courseStructureQueries.data ?? [],
    selectedCourseId
  );
  const courseOptions = courseStructureQueries.data ?? [];
  const assignmentSourcePending = isTeacherScopeBlocked
    ? coursesQuery.isPending || courseStructureQueries.isPending
    : assignmentsQuery.isPending;
  const assignmentSourceError = isTeacherScopeBlocked
    ? coursesQuery.error || courseStructureQueries.error
    : assignmentsQuery.error;
  const assignmentSourceReady = isTeacherScopeBlocked
    ? courseStructureQueries.isSuccess
    : assignmentsQuery.isSuccess;
  const submissions = submissionsQuery.data?.items ?? [];
  const submissionsTotal = submissionsQuery.data?.total ?? 0;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title="提交与批改"
        description="按作业查看学员提交，查看每次批改历史，并新增批改。"
      />

      {canReadSubmissions && !canReview && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="提交与批改" />
      )}

      {/* Assignment selector */}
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
          {canReadSubmissions && isTeacherScopeBlocked && !canReadCourses && (
            <AdminForbiddenState
              compact
              title="无课程读取权限"
              description="教师批改选择器需要读取当前账号已绑定的课程范围。"
            />
          )}
          {canReadSubmissions && isTeacherScopeBlocked && canReadCourses && (
            <>
              {assignmentSourcePending && (
                <Skeleton className="h-9 w-full max-w-sm" />
              )}
              {assignmentSourceError && (
                <AdminErrorState
                  error={assignmentSourceError}
                  onRetry={() => {
                    void coursesQuery.refetch();
                    void courseStructureQueries.refetch();
                  }}
                  retrying={
                    coursesQuery.isFetching || courseStructureQueries.isFetching
                  }
                  title="加载教师课程作业失败"
                  compact
                />
              )}
              {assignmentSourceReady && courseStructureQueries.isSuccess && (
                <div className="mb-4 space-y-2">
                  <Label htmlFor="grading-course-select">课程筛选</Label>
                  <Select
                    value={selectedCourseId ?? 'all'}
                    onValueChange={(value) => {
                      setSelectedCourseId(value === 'all' ? null : value);
                      setSelectedAssignmentId(null);
                      setSubmissionsPage(1);
                    }}
                  >
                    <SelectTrigger
                      id="grading-course-select"
                      className="w-full max-w-sm"
                    >
                      <SelectValue placeholder="全部已绑定课程" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部已绑定课程</SelectItem>
                      {courseOptions.map((course) => (
                        <SelectItem key={course.id} value={course.id}>
                          {course.title || course.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {assignmentSourceReady && visibleAssignments.length === 0 && (
                <AdminEmptyState
                  title={
                    selectedCourseId ? '该课程暂无可批改作业' : '暂无可批改作业'
                  }
                  description={
                    selectedCourseId
                      ? '当前课程结构中暂无引用作业的小节。'
                      : '已绑定课程的结构中暂无引用作业的小节。'
                  }
                />
              )}
              {assignmentSourceReady && visibleAssignments.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="grading-assignment-select">
                    已绑定课程作业
                  </Label>
                  <Select
                    value={selectedAssignmentId ?? 'none'}
                    onValueChange={(value) => {
                      setSelectedAssignmentId(value === 'none' ? null : value);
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
                      {visibleAssignments.map((assignment) => (
                        <SelectItem key={assignment.id} value={assignment.id}>
                          {assignment.name} ·{' '}
                          {assignment.courseTitle ||
                            assignment.courseId ||
                            '未关联课程'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </>
          )}
          {canReadSubmissions && isAdmin && courseStructureQueries.isError && (
            <AdminErrorState
              error={courseStructureQueries.error}
              onRetry={() => courseStructureQueries.refetch()}
              retrying={courseStructureQueries.isFetching}
              title="加载作业课程归属失败"
              compact
            />
          )}
          {canReadSubmissions && isAdmin && (
            <>
              {!canReadAssignments && (
                <AdminForbiddenState
                  compact
                  title="无作业读取权限"
                  description="当前账号无法读取全局作业列表，不能进入管理员批改选择器。"
                />
              )}
              {canReadAssignments && courseStructureQueries.isSuccess && (
                <div className="mb-4 space-y-2">
                  <Label htmlFor="grading-course-select">课程筛选</Label>
                  <Select
                    value={selectedCourseId ?? 'all'}
                    onValueChange={(value) => {
                      setSelectedCourseId(value === 'all' ? null : value);
                      setSelectedAssignmentId(null);
                      setSubmissionsPage(1);
                    }}
                  >
                    <SelectTrigger
                      id="grading-course-select"
                      className="w-full max-w-sm"
                    >
                      <SelectValue placeholder="全部课程" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部课程</SelectItem>
                      {courseOptions.map((course) => (
                        <SelectItem key={course.id} value={course.id}>
                          {course.title || course.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {canReadAssignments && assignmentsQuery.isPending && (
                <Skeleton className="h-9 w-full max-w-sm" />
              )}
              {canReadAssignments && assignmentsQuery.isError && (
                <AdminErrorState
                  error={assignmentsQuery.error}
                  onRetry={() => assignmentsQuery.refetch()}
                  retrying={assignmentsQuery.isFetching}
                  title="加载作业列表失败"
                  compact
                />
              )}
              {canReadAssignments &&
                assignmentsQuery.isSuccess &&
                visibleAssignments.length === 0 && (
                  <AdminEmptyState
                    title={
                      selectedCourseId
                        ? '该课程暂无可批改作业'
                        : '暂无可批改的作业'
                    }
                    description={
                      selectedCourseId
                        ? '当前课程结构中暂无引用作业的小节。'
                        : '当前没有已创建的作业，请先在课程中创建作业。'
                    }
                  />
                )}
              {canReadAssignments &&
                assignmentsQuery.isSuccess &&
                visibleAssignments.length > 0 && (
                  <div className="space-y-2">
                    <Label htmlFor="grading-assignment-select">作业</Label>
                    <Select
                      value={selectedAssignmentId ?? 'none'}
                      onValueChange={(value) => {
                        if (value === 'none') {
                          setSelectedAssignmentId(null);
                        } else {
                          setSelectedAssignmentId(value);
                          setSubmissionsPage(1);
                        }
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
                        {visibleAssignments.map((assignment) => (
                          <SelectItem key={assignment.id} value={assignment.id}>
                            {assignment.name || '未命名作业'} · {assignment.id}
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
          <CardContent>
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
        assignmentSourceReady &&
        assignments.length > 0 && (
          <Card>
            <CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
              <FileText className="text-muted-foreground size-8" />
              <div>
                <p className="font-medium">选择作业开始批改</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  请在上方选择一个作业，查看该作业的学员提交。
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

                <reviewForm.Field name="feedback">
                  {(field) => (
                    <div className="space-y-2">
                      <Label htmlFor={field.name}>批改反馈</Label>
                      <Textarea
                        id={field.name}
                        name={field.name}
                        value={(field.state.value as string) ?? ''}
                        onChange={(event) =>
                          field.handleChange(event.target.value)
                        }
                        onBlur={field.handleBlur}
                        placeholder="请输入对本次提交的批改反馈和建议"
                        rows={5}
                        disabled={reviewMutation.isPending}
                        aria-invalid={
                          field.state.meta.isTouched &&
                          field.state.meta.errors.length > 0
                            ? true
                            : undefined
                        }
                      />
                      {field.state.meta.isTouched &&
                        field.state.meta.errors.length > 0 && (
                          <p className="text-destructive text-xs">
                            {String(
                              (
                                field.state.meta.errors[0] as
                                  | { message?: string }
                                  | undefined
                              )?.message ??
                                field.state.meta.errors[0] ??
                                ''
                            )}
                          </p>
                        )}
                    </div>
                  )}
                </reviewForm.Field>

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
                      !reviewForm.state.values.feedback.trim() ||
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
    </div>
  );
}

export const Route = createFileRoute('/admin/grading')({
  component: GradingPage,
});
