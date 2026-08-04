import { useState } from 'react';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  ArrowLeft,
  History,
  Link2,
  Pencil,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { Link } from '@/core/i18n/navigation';
import {
  apiDelete,
  ApiError,
  apiGet,
  apiPost,
  apiPut,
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
  AdminLoadingState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import {
  normalizeAdminAssignmentVersion,
  normalizeAdminChapter,
  normalizeAdminCourse,
  normalizeAdminCourseAssignment,
  normalizeAdminLesson,
  type AdminAssignmentDetail,
  type AdminAssignmentVersion,
  type AdminChapter,
  type AdminCourse,
  type AdminCourseAssignment,
  type AdminLesson,
} from '../../../-course-types';

function mutationError(
  error: unknown,
  title: string,
  onRetry: () => void,
  onReload: () => void,
  retrying: boolean
) {
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        compact
        message={error.message}
        onReload={onReload}
        retrying={retrying}
      />
    );
  }
  return (
    <AdminErrorState
      compact
      error={error}
      onRetry={onRetry}
      retrying={retrying}
      title={title}
    />
  );
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function CourseAssignmentsPage() {
  const { courseId } = Route.useParams();
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canRead =
    permissionsQuery.data?.codes?.includes('assignments.read') ?? false;
  const canWrite =
    permissionsQuery.data?.codes?.includes('assignments.write') ?? false;

  const [bindingId, setBindingId] = useState<string | null>(null);
  const [versionsTarget, setVersionsTarget] =
    useState<AdminCourseAssignment | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<AdminCourseAssignment | null>(null);
  const [publishFailure, setPublishFailure] = useState<{
    id: string;
    error: unknown;
  } | null>(null);

  const courseQuery = useQuery({
    queryKey: ['admin-course', courseId],
    queryFn: () =>
      apiGet<AdminCourse>(`/api/admin/courses/${encodeURIComponent(courseId)}`),
  });
  const assignmentsQuery = useQuery({
    queryKey: ['admin-course-assignments', courseId],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<AdminCourseAssignment>>(
            pageQuery(
              `/api/admin/courses/${encodeURIComponent(courseId)}/assignments`,
              { page, pageSize }
            )
          ),
        100
      );
      return {
        items: result.items.map(normalizeAdminCourseAssignment),
        total: result.total,
      };
    },
  });

  const detailId = bindingId ?? versionsTarget?.id ?? null;
  const detailQuery = useQuery({
    queryKey: ['admin-assignment-detail', detailId],
    queryFn: () =>
      apiGet<AdminAssignmentDetail>(
        `/api/admin/assignments/${encodeURIComponent(detailId!)}`
      ),
    enabled: detailId !== null,
  });

  const chaptersQuery = useQuery({
    queryKey: ['admin-assignment-binding-chapters', courseId],
    // The chapters API returns a plain array (listChapters), not a paged
    // envelope; shape it into the { items, total } the dialog expects.
    queryFn: async () => {
      const chapters = await apiGet<AdminChapter[]>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/chapters`
      );
      const items = chapters.map(normalizeAdminChapter);
      return { items, total: items.length };
    },
    enabled: bindingId !== null,
  });
  const lessonQueries = useQueries({
    queries: (chaptersQuery.data?.items ?? []).map((chapter) => ({
      queryKey: ['admin-chapter-lessons', chapter.id],
      queryFn: () =>
        apiGet<AdminLesson[]>(
          `/api/admin/chapters/${encodeURIComponent(chapter.id)}/lessons`
        ),
    })),
  });

  const versionsQuery = useQuery({
    queryKey: ['admin-assignment-versions', versionsTarget?.id],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<AdminAssignmentVersion>>(
            pageQuery(
              `/api/admin/assignments/${encodeURIComponent(versionsTarget!.id)}/versions`,
              { page, pageSize }
            )
          ),
        100
      );
      return {
        items: result.items.map(normalizeAdminAssignmentVersion),
        total: result.total,
      };
    },
    enabled: versionsTarget !== null,
  });

  function invalidateAssignments(assignmentId?: string) {
    queryClient.invalidateQueries({
      queryKey: ['admin-course-assignments', courseId],
    });
    if (assignmentId) {
      queryClient.invalidateQueries({
        queryKey: ['admin-assignment-detail', assignmentId],
      });
      queryClient.invalidateQueries({
        queryKey: ['admin-assignment-versions', assignmentId],
      });
    }
  }

  const publishMutation = useMutation({
    mutationFn: (assignment: AdminCourseAssignment) =>
      apiPost(
        `/api/admin/assignments/${encodeURIComponent(assignment.id)}/publish`,
        {
          expectedCurrentVersionId: assignment.currentVersionId,
        }
      ),
    onSuccess: () => {
      toast.success('作业已发布');
      invalidateAssignments();
    },
    onError: (error: Error, assignment) => {
      setPublishFailure({ id: assignment.id, error });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (input: { assignmentId: string; versionId: string }) =>
      apiPost(
        `/api/admin/assignments/${encodeURIComponent(input.assignmentId)}/versions/${encodeURIComponent(input.versionId)}/restore`
      ),
    onSuccess: () => {
      toast.success('已恢复历史版本');
      invalidateAssignments();
      setVersionsTarget(null);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (assignment: AdminCourseAssignment) =>
      apiDelete(`/api/admin/assignments/${encodeURIComponent(assignment.id)}`),
    onSuccess: () => {
      toast.success('作业已删除');
      setDeleteTarget(null);
      invalidateAssignments();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const bindMutation = useMutation({
    mutationFn: async (input: { lessonId: string; assignmentId: string }) => {
      const current = await apiGet<{ assignmentIds: string[] }>(
        `/api/admin/lessons/${encodeURIComponent(input.lessonId)}/assignments`
      );
      const assignmentIds = (current.assignmentIds ?? []).filter(
        (id: string) => id !== input.assignmentId
      );
      assignmentIds.push(input.assignmentId);
      return apiPut<unknown>(
        `/api/admin/lessons/${encodeURIComponent(input.lessonId)}/assignments`,
        { assignmentIds }
      );
    },
    onSuccess: () => {
      toast.success('已绑定到小节');
      setBindingId(null);
      invalidateAssignments();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const assignments = assignmentsQuery.data?.items ?? [];
  const course = courseQuery.data;

  if (permissionsQuery.isPending) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminLoadingState />
      </div>
    );
  }

  if (!canRead) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminForbiddenState
          title="无作业读取权限"
          description="当前账号没有读取作业资源的权限。"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <Link
        href={`/admin/courses/${courseId}`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft data-icon="inline-start" />
        返回课程详情
      </Link>

      <AdminPageHeader
        eyebrow="管理后台 / 学院运营"
        title={`课程作业 · ${course?.title ?? (courseQuery.isError ? '课程加载失败' : '未命名课程')}`}
        description="作业归属当前课程；保存生成不可变版本，学员始终看到已发布版本。编辑在独立页面完成。"
        action={
          canWrite ? (
            <Link
              href={`/admin/courses/${courseId}/assignments/new`}
              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-2 rounded-md px-4 text-sm font-medium"
            >
              <Plus data-icon="inline-start" />
              新建作业
            </Link>
          ) : undefined
        }
      />

      {!canWrite && <AdminReadOnlyNotice resource="课程作业" />}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">作业列表</CardTitle>
          <CardDescription>
            草稿修改不影响学员；发布后学员看到发布版本，再次保存会产生未发布修改。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {assignmentsQuery.isPending && (
            <AdminLoadingState label="正在加载作业" />
          )}
          {assignmentsQuery.isError && (
            <AdminErrorState
              compact
              error={assignmentsQuery.error}
              onRetry={() => assignmentsQuery.refetch()}
              retrying={assignmentsQuery.isFetching}
            />
          )}
          {assignmentsQuery.isSuccess && assignments.length === 0 && (
            <AdminEmptyState
              title="暂无作业"
              description="创建作业后，可在课程详情页把作业绑定到小节。"
            />
          )}
          {assignments.map((assignment) => (
            <div key={assignment.id} className="min-w-0 rounded-md border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {canWrite ? (
                      <Link
                        href={`/admin/courses/${courseId}/assignments/${assignment.id}/edit`}
                        className="font-medium break-words hover:underline"
                        title="编辑作业"
                      >
                        {assignment.name}
                      </Link>
                    ) : (
                      <p className="font-medium break-words">
                        {assignment.name}
                      </p>
                    )}
                    {assignment.currentVersionNo != null && (
                      <Badge variant="outline">
                        V{assignment.currentVersionNo}
                      </Badge>
                    )}
                    {assignment.isPublished ? (
                      <Badge>已发布</Badge>
                    ) : (
                      <Badge variant="secondary">未发布</Badge>
                    )}
                    {assignment.isPublished &&
                      assignment.hasUnpublishedChanges && (
                        <Badge variant="destructive">有未发布修改</Badge>
                      )}
                  </div>
                  <dl className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <div>
                      <dt className="inline">开放：</dt>
                      <dd className="inline">
                        {formatDate(assignment.availableFrom)}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">截止：</dt>
                      <dd className="inline">{formatDate(assignment.dueAt)}</dd>
                    </div>
                    <div>
                      <dt className="inline">最大提交次数：</dt>
                      <dd className="inline">
                        {assignment.maxAttempts ?? '不限'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">绑定小节：</dt>
                      <dd className="inline">{assignment.lessonCount}</dd>
                    </div>
                  </dl>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canWrite && (
                    <Link
                      href={`/admin/courses/${courseId}/assignments/${assignment.id}/edit`}
                      className="border-input hover:bg-muted inline-flex h-8 items-center gap-2 rounded-md border px-3 text-sm"
                    >
                      <Pencil data-icon="inline-start" />
                      编辑
                    </Link>
                  )}
                  {canWrite && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        publishMutation.isPending ||
                        (assignment.isPublished &&
                          !assignment.hasUnpublishedChanges)
                      }
                      onClick={() => publishMutation.mutate(assignment)}
                    >
                      <Send data-icon="inline-start" />
                      发布
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setVersionsTarget(assignment)}
                  >
                    <History data-icon="inline-start" />
                    版本历史
                  </Button>
                  {canWrite && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setBindingId(assignment.id)}
                    >
                      <Link2 data-icon="inline-start" />
                      绑定小节
                    </Button>
                  )}
                  {canWrite && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        deleteMutation.reset();
                        setDeleteTarget(assignment);
                      }}
                    >
                      <Trash2 data-icon="inline-start" />
                      删除
                    </Button>
                  )}
                </div>
              </div>
              {publishFailure?.id === assignment.id && (
                <div className="mt-3">
                  {mutationError(
                    publishFailure.error,
                    '作业发布失败',
                    () => publishMutation.mutate(assignment),
                    () => {
                      setPublishFailure(null);
                      invalidateAssignments(assignment.id);
                    },
                    publishMutation.isPending
                  )}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* 版本历史 */}
      <Dialog
        open={versionsTarget !== null}
        onOpenChange={(open) => {
          if (!open && !restoreMutation.isPending) setVersionsTarget(null);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>版本历史</DialogTitle>
            <DialogDescription>
              历史版本不可变；恢复会复制为新版本，不会覆盖旧版本。
            </DialogDescription>
          </DialogHeader>
          {versionsQuery.isPending && <AdminLoadingState />}
          {versionsQuery.isError && (
            <AdminErrorState
              compact
              error={versionsQuery.error}
              onRetry={() => versionsQuery.refetch()}
              retrying={versionsQuery.isFetching}
            />
          )}
          <div className="flex flex-col gap-2">
            {(versionsQuery.data?.items ?? []).map((version) => (
              <div
                key={version.id}
                className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm"
              >
                <Badge variant="outline">V{version.versionNo}</Badge>
                <span className="min-w-0 flex-1 truncate">{version.name}</span>
                {version.isCurrent && <Badge>当前</Badge>}
                {version.isPublished && <Badge>已发布</Badge>}
                <span className="text-muted-foreground text-xs">
                  {version.createdByName || version.createdBy}
                </span>
                <time className="text-muted-foreground text-xs">
                  {formatDate(version.createdAt)}
                </time>
                {canWrite && !version.isCurrent ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={restoreMutation.isPending}
                    onClick={() =>
                      restoreMutation.mutate({
                        assignmentId: versionsTarget!.id,
                        versionId: version.id,
                      })
                    }
                  >
                    恢复
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* 绑定小节 */}
      <Dialog
        open={bindingId !== null}
        onOpenChange={(open) => {
          if (!open && !bindMutation.isPending) setBindingId(null);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>绑定小节</DialogTitle>
            <DialogDescription>
              作业只能绑定到同一课程的小节；绑定后共享同一套提交历史。
            </DialogDescription>
          </DialogHeader>
          {(chaptersQuery.isPending || detailQuery.isPending) && (
            <AdminLoadingState />
          )}
          {(chaptersQuery.isError || detailQuery.isError) && (
            <AdminErrorState
              compact
              error={chaptersQuery.error ?? detailQuery.error}
              onRetry={() => {
                void chaptersQuery.refetch();
                void detailQuery.refetch();
              }}
              retrying={chaptersQuery.isFetching || detailQuery.isFetching}
            />
          )}
          <div className="flex flex-col gap-3">
            {(chaptersQuery.data?.items ?? []).map((chapter, chapterIndex) => (
              <div key={chapter.id}>
                <p className="mb-1 text-sm font-medium">{chapter.title}</p>
                <div className="flex flex-col gap-1">
                  {(lessonQueries[chapterIndex]?.data ?? []).map((lesson) => {
                    const bound = (detailQuery.data?.lessons ?? []).some(
                      (item) => item.lessonId === lesson.id
                    );
                    return (
                      <div
                        key={lesson.id}
                        className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {lesson.title}
                        </span>
                        {bound ? (
                          <Badge variant="secondary">已绑定</Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={bindMutation.isPending}
                            onClick={() =>
                              bindMutation.mutate({
                                lessonId: lesson.id,
                                assignmentId: bindingId!,
                              })
                            }
                          >
                            绑定
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* 删除 */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除作业</DialogTitle>
            <DialogDescription>
              删除前必须解除所有有效小节绑定；已产生的提交历史保留。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleteTarget(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() =>
                deleteTarget && deleteMutation.mutate(deleteTarget)
              }
            >
              {deleteMutation.isPending ? '删除中' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/courses/$courseId_/assignments/')({
  component: CourseAssignmentsPage,
});
