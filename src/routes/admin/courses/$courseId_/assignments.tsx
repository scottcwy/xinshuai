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
  apiPatch,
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
import {
  AssignmentDocEditor,
  assignmentDocHasText,
  emptyAssignmentDoc,
} from '@/components/assignment-doc-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
  normalizeAdminAssignmentDetail,
  normalizeAdminAssignmentVersion,
  normalizeAdminChapter,
  normalizeAdminCourse,
  normalizeAdminCourseAssignment,
  normalizeAdminLesson,
  type AdminAssignmentAttachment,
  type AdminAssignmentDetail,
  type AdminCourse,
  type AdminCourseAssignment,
} from '../../-course-types';
import { MediaAssetPicker } from '../../-media-asset-picker';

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

/** ISO timestamp → datetime-local input value（浏览器本地时区）。 */
function toDateTimeInput(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDateTimeInput(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

type AttachmentDraft = {
  assetId: string | null;
  type: 'image' | 'video';
  title: string;
};

type AssignmentPayload = {
  name: string;
  contentDoc: unknown;
  attachments: Array<{
    assetId: string;
    type: 'image' | 'video';
    title: string | null;
  }>;
  availableFrom: string | null;
  dueAt: string | null;
  maxAttempts: number | null;
  changeNote: string | null;
};

function CourseAssignmentsPage() {
  const { courseId } = Route.useParams();
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canRead =
    permissionsQuery.data?.hasPermission('assignments.read') ?? false;
  const canWrite =
    permissionsQuery.data?.hasPermission('assignments.write') ?? false;

  const [editorState, setEditorState] = useState<
    { mode: 'create' } | { mode: 'edit'; id: string } | null
  >(null);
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
    queryFn: async () =>
      normalizeAdminCourse(
        await apiGet<AdminCourse>(
          `/api/admin/courses/${encodeURIComponent(courseId)}`
        )
      ),
    enabled: Boolean(courseId),
    retry: false,
  });

  const assignmentsQuery = useQuery({
    queryKey: ['admin-course-assignments', courseId],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery(
              `/api/admin/courses/${encodeURIComponent(courseId)}/assignments`,
              { page, pageSize }
            )
          ),
        100
      );
      return {
        ...result,
        items: result.items.map(normalizeAdminCourseAssignment),
      };
    },
    enabled: Boolean(courseId) && canRead,
    retry: false,
  });

  const detailId =
    editorState?.mode === 'edit' ? editorState.id : (bindingId ?? null);
  const detailQuery = useQuery({
    queryKey: ['admin-assignment-detail', detailId],
    queryFn: async () =>
      normalizeAdminAssignmentDetail(
        await apiGet<unknown>(
          `/api/admin/assignments/${encodeURIComponent(detailId ?? '')}`
        )
      ),
    enabled: Boolean(detailId),
    retry: false,
  });

  const chaptersQuery = useQuery({
    queryKey: ['admin-course-chapters', courseId],
    queryFn: async () => {
      const result = await apiGet<unknown[]>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/chapters`
      );
      return result.map(normalizeAdminChapter);
    },
    enabled: Boolean(courseId) && Boolean(bindingId),
    retry: false,
  });

  const lessonQueries = useQueries({
    queries: (chaptersQuery.data ?? []).map((chapter) => ({
      queryKey: ['admin-chapter-lessons', chapter.id],
      queryFn: async () => {
        const result = await apiGet<unknown[]>(
          `/api/admin/chapters/${encodeURIComponent(chapter.id)}/lessons`
        );
        return result.map(normalizeAdminLesson);
      },
      enabled: chaptersQuery.isSuccess,
      retry: false,
    })),
  });

  const versionsQuery = useQuery({
    queryKey: ['admin-assignment-versions', versionsTarget?.id ?? ''],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery(
              `/api/admin/assignments/${encodeURIComponent(
                versionsTarget?.id ?? ''
              )}/versions`,
              { page, pageSize }
            )
          ),
        100
      );
      return result.items.map(normalizeAdminAssignmentVersion);
    },
    enabled: Boolean(versionsTarget),
    retry: false,
  });

  function invalidateAssignments(assignmentId?: string) {
    queryClient.invalidateQueries({
      queryKey: ['admin-course-assignments', courseId],
    });
    if (assignmentId) {
      queryClient.invalidateQueries({
        queryKey: ['admin-assignment-detail', assignmentId],
      });
    }
  }

  const createMutation = useMutation({
    mutationFn: (payload: AssignmentPayload) =>
      apiPost<unknown>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/assignments`,
        payload
      ),
    onSuccess: () => {
      toast.success('作业已创建（草稿）');
      setEditorState(null);
      invalidateAssignments();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      assignmentId,
      expectedCurrentVersionId,
      payload,
    }: {
      assignmentId: string;
      expectedCurrentVersionId: string | null;
      payload: AssignmentPayload;
    }) =>
      apiPatch<unknown>(
        `/api/admin/assignments/${encodeURIComponent(assignmentId)}`,
        { ...payload, expectedCurrentVersionId }
      ),
    onSuccess: (_result, variables) => {
      toast.success('作业已保存为新版本');
      setEditorState(null);
      invalidateAssignments(variables.assignmentId);
    },
  });

  const publishMutation = useMutation({
    mutationFn: (assignment: AdminCourseAssignment) =>
      apiPost<unknown>(
        `/api/admin/assignments/${encodeURIComponent(assignment.id)}/publish`,
        { expectedCurrentVersionId: assignment.currentVersionId }
      ),
    onSuccess: (_result, assignment) => {
      toast.success('作业已发布');
      setPublishFailure(null);
      invalidateAssignments(assignment.id);
    },
    onError: (error, assignment) =>
      setPublishFailure({ id: assignment.id, error }),
  });

  const restoreMutation = useMutation({
    mutationFn: ({
      assignmentId,
      versionId,
    }: {
      assignmentId: string;
      versionId: string;
    }) =>
      apiPost<unknown>(
        `/api/admin/assignments/${encodeURIComponent(
          assignmentId
        )}/versions/${encodeURIComponent(versionId)}/restore`
      ),
    onSuccess: (_result, variables) => {
      toast.success('已从历史版本恢复为新草稿版本');
      invalidateAssignments(variables.assignmentId);
      queryClient.invalidateQueries({
        queryKey: ['admin-assignment-versions', variables.assignmentId],
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (assignmentId: string) =>
      apiDelete<unknown>(
        `/api/admin/assignments/${encodeURIComponent(assignmentId)}`
      ),
    onSuccess: () => {
      toast.success('作业已删除');
      setDeleteTarget(null);
      invalidateAssignments();
    },
  });

  const bindMutation = useMutation({
    mutationFn: async ({
      lessonId,
      assignmentId,
      bind,
    }: {
      lessonId: string;
      assignmentId: string;
      bind: boolean;
    }) => {
      // 整体替换语义：先读当前绑定，再增删目标作业。
      const current = await apiGet<{ assignmentIds: string[] }>(
        `/api/admin/lessons/${encodeURIComponent(lessonId)}/assignments`
      );
      const assignmentIds = (current.assignmentIds ?? []).filter(
        (id) => id !== assignmentId
      );
      if (bind) assignmentIds.push(assignmentId);
      return apiPut<unknown>(
        `/api/admin/lessons/${encodeURIComponent(lessonId)}/assignments`,
        { assignmentIds }
      );
    },
    onSuccess: (_result, variables) => {
      invalidateAssignments(variables.assignmentId);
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
        title={`课程作业 · ${course?.title ?? courseId}`}
        description="作业归属当前课程；保存生成不可变版本，学员始终看到已发布版本。"
        action={
          canWrite ? (
            <Button
              onClick={() => {
                createMutation.reset();
                setEditorState({ mode: 'create' });
              }}
            >
              <Plus data-icon="inline-start" />
              新建作业
            </Button>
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
                    <p className="font-medium break-words">{assignment.name}</p>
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
                  <p className="text-muted-foreground mt-1 font-mono text-xs break-all">
                    {assignment.id}
                  </p>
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
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        updateMutation.reset();
                        setEditorState({ mode: 'edit', id: assignment.id });
                      }}
                    >
                      <Pencil data-icon="inline-start" />
                      编辑
                    </Button>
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

      <AssignmentEditorDialog
        key={
          editorState?.mode === 'edit'
            ? `edit-${editorState.id}-${detailQuery.data?.currentVersionId ?? ''}`
            : 'create'
        }
        open={editorState !== null}
        mode={editorState?.mode ?? 'create'}
        detail={
          editorState?.mode === 'edit' ? (detailQuery.data ?? null) : null
        }
        detailPending={editorState?.mode === 'edit' && detailQuery.isPending}
        detailError={editorState?.mode === 'edit' ? detailQuery.error : null}
        onRetryDetail={() => void detailQuery.refetch()}
        pending={createMutation.isPending || updateMutation.isPending}
        error={
          editorState?.mode === 'create'
            ? createMutation.error
            : updateMutation.error
        }
        onReloadError={() => {
          createMutation.reset();
          updateMutation.reset();
          invalidateAssignments(
            editorState?.mode === 'edit' ? editorState.id : undefined
          );
        }}
        onClose={() => {
          if (!createMutation.isPending && !updateMutation.isPending) {
            setEditorState(null);
          }
        }}
        onSubmit={(payload) => {
          if (editorState?.mode === 'edit' && detailQuery.data) {
            updateMutation.mutate({
              assignmentId: editorState.id,
              expectedCurrentVersionId: detailQuery.data.currentVersionId,
              payload,
            });
          } else {
            createMutation.mutate(payload);
          }
        }}
      />

      <Dialog
        open={Boolean(versionsTarget)}
        onOpenChange={(open) => {
          if (!open && !restoreMutation.isPending) setVersionsTarget(null);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>版本历史</DialogTitle>
            <DialogDescription>
              {versionsTarget?.name} ·
              恢复旧版本会复制为新的草稿版本，不改写历史。
            </DialogDescription>
          </DialogHeader>
          {versionsQuery.isPending && (
            <AdminLoadingState label="正在加载版本" />
          )}
          {versionsQuery.isError && (
            <AdminErrorState
              compact
              error={versionsQuery.error}
              onRetry={() => versionsQuery.refetch()}
              retrying={versionsQuery.isFetching}
            />
          )}
          {restoreMutation.error &&
            mutationError(
              restoreMutation.error,
              '版本恢复失败',
              () =>
                restoreMutation.variables &&
                restoreMutation.mutate(restoreMutation.variables),
              () => {
                restoreMutation.reset();
                void versionsQuery.refetch();
              },
              restoreMutation.isPending
            )}
          <div className="flex flex-col gap-2">
            {(versionsQuery.data ?? []).map((version) => (
              <div key={version.id} className="min-w-0 rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">V{version.versionNo}</Badge>
                    <p className="font-medium break-words">{version.name}</p>
                    {version.isCurrent && (
                      <Badge variant="secondary">当前</Badge>
                    )}
                    {version.isPublished && <Badge>已发布</Badge>}
                  </div>
                  {canWrite && versionsTarget && !version.isCurrent && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={restoreMutation.isPending}
                      onClick={() =>
                        restoreMutation.mutate({
                          assignmentId: versionsTarget.id,
                          versionId: version.id,
                        })
                      }
                    >
                      恢复此版本
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground mt-1 text-xs break-words">
                  {version.changeNote || '无变更说明'} ·{' '}
                  {version.createdByName || version.createdBy || '未知'} ·{' '}
                  {formatDate(version.createdAt)} · 附件{' '}
                  {version.attachmentCount}
                </p>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(bindingId)}
        onOpenChange={(open) => {
          if (!open && !bindMutation.isPending) setBindingId(null);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>绑定小节</DialogTitle>
            <DialogDescription>
              勾选小节即把该作业加入小节的作业列表（同课程内多对多）。
            </DialogDescription>
          </DialogHeader>
          {bindMutation.error &&
            mutationError(
              bindMutation.error,
              '小节绑定失败',
              () =>
                bindMutation.variables &&
                bindMutation.mutate(bindMutation.variables),
              () => {
                bindMutation.reset();
                if (bindingId) invalidateAssignments(bindingId);
              },
              bindMutation.isPending
            )}
          {(chaptersQuery.isPending || detailQuery.isPending) && (
            <AdminLoadingState label="正在加载课程结构" />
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
          {chaptersQuery.isSuccess &&
            (chaptersQuery.data ?? []).length === 0 && (
              <AdminEmptyState
                title="暂无章节"
                description="请先在课程详情页创建章节与小节。"
              />
            )}
          <div className="flex flex-col gap-3">
            {(chaptersQuery.data ?? []).map((chapter, index) => {
              const lessons = lessonQueries[index]?.data ?? [];
              return (
                <div key={chapter.id} className="min-w-0 rounded-md border p-3">
                  <p className="font-medium break-words">{chapter.title}</p>
                  {lessonQueries[index]?.isPending && (
                    <p className="text-muted-foreground mt-2 text-xs">
                      正在加载小节…
                    </p>
                  )}
                  {lessons.length === 0 && lessonQueries[index]?.isSuccess && (
                    <p className="text-muted-foreground mt-2 text-xs">
                      该章节暂无小节。
                    </p>
                  )}
                  <div className="mt-2 flex flex-col gap-2">
                    {lessons.map((lesson) => {
                      const bound = (detailQuery.data?.lessons ?? []).some(
                        (item) => item.lessonId === lesson.id
                      );
                      return (
                        <label
                          key={lesson.id}
                          className="flex min-w-0 items-center gap-2 text-sm"
                        >
                          <Checkbox
                            checked={bound}
                            disabled={bindMutation.isPending || !bindingId}
                            onCheckedChange={(checked) => {
                              if (!bindingId) return;
                              bindMutation.mutate({
                                lessonId: lesson.id,
                                assignmentId: bindingId,
                                bind: checked === true,
                              });
                            }}
                          />
                          <span className="break-words">{lesson.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBindingId(null)}
              disabled={bindMutation.isPending}
            >
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除作业</DialogTitle>
            <DialogDescription>
              删除“{deleteTarget?.name}
              ”后将不再显示；仍绑定在有效小节上的作业无法删除。
            </DialogDescription>
          </DialogHeader>
          {deleteMutation.error &&
            mutationError(
              deleteMutation.error,
              '作业删除失败',
              () => deleteTarget && deleteMutation.mutate(deleteTarget.id),
              () => {
                deleteMutation.reset();
                invalidateAssignments();
              },
              deleteMutation.isPending
            )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() =>
                deleteTarget && deleteMutation.mutate(deleteTarget.id)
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

function AssignmentEditorDialog({
  open,
  mode,
  detail,
  detailPending,
  detailError,
  onRetryDetail,
  pending,
  error,
  onReloadError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  detail: AdminAssignmentDetail | null;
  detailPending: boolean;
  detailError: unknown;
  onRetryDetail: () => void;
  pending: boolean;
  error: unknown;
  onReloadError: () => void;
  onClose: () => void;
  onSubmit: (payload: AssignmentPayload) => void;
}) {
  const version = detail?.currentVersion ?? null;
  const [name, setName] = useState(version?.name ?? detail?.name ?? '');
  const [doc, setDoc] = useState<unknown>(
    version?.contentDoc ?? emptyAssignmentDoc()
  );
  const [attachments, setAttachments] = useState<AttachmentDraft[]>(
    (version?.attachments ?? []).map((item: AdminAssignmentAttachment) => ({
      assetId: item.assetId,
      type: item.type,
      title: item.title ?? '',
    }))
  );
  const [availableFrom, setAvailableFrom] = useState(
    toDateTimeInput(detail?.availableFrom ?? null)
  );
  const [dueAt, setDueAt] = useState(toDateTimeInput(detail?.dueAt ?? null));
  const [maxAttempts, setMaxAttempts] = useState(
    detail?.maxAttempts == null ? '' : String(detail.maxAttempts)
  );
  const [changeNote, setChangeNote] = useState('');
  const [validationMessage, setValidationMessage] = useState<string | null>(
    null
  );

  const waitingForDetail = mode === 'edit' && !detail;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!name.trim()) {
      setValidationMessage('请输入作业名称');
      return;
    }
    if (!assignmentDocHasText(doc)) {
      setValidationMessage('作业正文不能为空');
      return;
    }
    if (attachments.some((item) => !item.assetId)) {
      setValidationMessage('存在未选择媒体资产的附件，请补全或移除');
      return;
    }
    if (maxAttempts.trim() && !/^[1-9]\d*$/.test(maxAttempts.trim())) {
      setValidationMessage('最大提交次数必须是不小于 1 的整数或留空');
      return;
    }
    setValidationMessage(null);
    onSubmit({
      name: name.trim(),
      contentDoc: doc,
      attachments: attachments.map((item) => ({
        assetId: item.assetId as string,
        type: item.type,
        title: item.title.trim() || null,
      })),
      availableFrom: fromDateTimeInput(availableFrom),
      dueAt: fromDateTimeInput(dueAt),
      maxAttempts: maxAttempts.trim() ? Number(maxAttempts) : null,
      changeNote: changeNote.trim() || null,
    });
  }

  function addAttachment(type: 'image' | 'video') {
    setAttachments((current) => [
      ...current,
      { assetId: null, type, title: '' },
    ]);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="max-h-[min(860px,calc(100vh-2rem))] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? '新建作业' : '编辑作业'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? '创建后为草稿版本，发布前学员不可见。'
              : '保存会生成新的不可变版本；已发布内容在再次发布前保持不变。'}
          </DialogDescription>
        </DialogHeader>
        {mode === 'edit' && detailPending && (
          <AdminLoadingState label="正在加载作业详情" />
        )}
        {mode === 'edit' && Boolean(detailError) && (
          <AdminErrorState
            compact
            error={detailError}
            onRetry={onRetryDetail}
            retrying={detailPending}
          />
        )}
        {error != null &&
          mutationError(
            error,
            mode === 'create' ? '作业创建失败' : '作业保存失败',
            () => undefined,
            onReloadError,
            pending
          )}
        {!waitingForDetail && (
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="assignment-name">作业名称</Label>
              <Input
                id="assignment-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={pending}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>作业正文</Label>
              <AssignmentDocEditor
                value={doc}
                onChange={setDoc}
                disabled={pending}
                placeholder="输入作业要求；图片和视频请使用下方附件"
              />
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>版本附件（图片 / 视频）</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => addAttachment('image')}
                  >
                    <Plus data-icon="inline-start" />
                    图片附件
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => addAttachment('video')}
                  >
                    <Plus data-icon="inline-start" />
                    视频附件
                  </Button>
                </div>
              </div>
              {attachments.length === 0 && (
                <p className="text-muted-foreground text-xs leading-5">
                  附件只保存媒体资产引用；未就绪的资产会阻止发布。
                </p>
              )}
              {attachments.map((item, index) => (
                <div
                  key={index}
                  className="flex flex-col gap-2 rounded-md border p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline">
                      {item.type === 'image' ? '图片' : '视频'}
                    </Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        setAttachments((current) =>
                          current.filter((_, i) => i !== index)
                        )
                      }
                    >
                      <Trash2 data-icon="inline-start" />
                      移除
                    </Button>
                  </div>
                  <MediaAssetPicker
                    value={item.assetId}
                    kind={item.type}
                    disabled={pending}
                    onChange={(assetId) =>
                      setAttachments((current) =>
                        current.map((entry, i) =>
                          i === index ? { ...entry, assetId } : entry
                        )
                      )
                    }
                  />
                  <Input
                    value={item.title}
                    placeholder="附件标题（可选）"
                    disabled={pending}
                    onChange={(event) =>
                      setAttachments((current) =>
                        current.map((entry, i) =>
                          i === index
                            ? { ...entry, title: event.target.value }
                            : entry
                        )
                      )
                    }
                  />
                </div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="assignment-available-from">开放时间</Label>
                <Input
                  id="assignment-available-from"
                  type="datetime-local"
                  value={availableFrom}
                  onChange={(event) => setAvailableFrom(event.target.value)}
                  disabled={pending}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="assignment-due-at">截止时间</Label>
                <Input
                  id="assignment-due-at"
                  type="datetime-local"
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                  disabled={pending}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="assignment-max-attempts">
                  最大提交次数（留空不限）
                </Label>
                <Input
                  id="assignment-max-attempts"
                  type="number"
                  min={1}
                  value={maxAttempts}
                  onChange={(event) => setMaxAttempts(event.target.value)}
                  disabled={pending}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="assignment-change-note">变更说明（可选）</Label>
                <Input
                  id="assignment-change-note"
                  value={changeNote}
                  onChange={(event) => setChangeNote(event.target.value)}
                  disabled={pending}
                />
              </div>
            </div>
            {validationMessage && (
              <p className="text-destructive text-sm">{validationMessage}</p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={pending}
              >
                取消
              </Button>
              <Button type="submit" disabled={pending}>
                {pending
                  ? '保存中'
                  : mode === 'create'
                    ? '创建草稿'
                    : '保存为新版本'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export const Route = createFileRoute('/admin/courses/$courseId_/assignments')({
  component: CourseAssignmentsPage,
});
