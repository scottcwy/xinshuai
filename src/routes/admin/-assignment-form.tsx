import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, LoaderCircle, Save, Send } from 'lucide-react';
import { toast } from 'sonner';

import { Link } from '@/core/i18n/navigation';
import { ApiError, apiGet, apiPatch, apiPost } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminErrorState,
  AdminForbiddenState,
  AdminLoadingState,
} from '@/components/admin/admin-state';
import {
  AssignmentEditor,
  buildDefaultMediaContext,
  editorDocHasText,
  type AssignmentEditorMediaContext,
} from '@/components/editor/assignment-editor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import {
  createdAssignmentIdFromResponse,
  createdAssignmentVersionIdFromResponse,
} from './-assignment-form-utils';
import {
  normalizeAdminAssignmentDetail,
  type AdminAssignmentDetail,
} from './-course-types';

function toDateTimeInput(value: string | null | undefined) {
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

/**
 * Frozen spec §4: blocks both in-app navigation and browser leave while the
 * form has unsaved content or an upload is in flight.
 */
function useUnsavedGuard(dirty: boolean, busy: boolean) {
  const blocker = useBlocker({
    shouldBlockFn: () => dirty || busy,
    enableBeforeUnload: true,
    withResolver: true,
  });
  useEffect(() => {
    if (blocker.status !== 'blocked') return;
    const ok = window.confirm(
      busy
        ? '有媒体上传进行中，离开会中断上传。确定离开吗？'
        : '有未保存的修改，确定离开吗？'
    );
    if (ok) blocker.proceed();
    else blocker.reset();
  }, [blocker, busy]);
}

export function AssignmentFormPage({
  mode,
  courseId,
  assignmentId,
}: {
  mode: 'create' | 'edit';
  courseId: string;
  assignmentId?: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canWrite =
    permissionsQuery.data?.codes?.includes('assignments.write') ?? false;

  const courseQuery = useQuery({
    queryKey: ['admin-course', courseId],
    queryFn: () => apiGet(`/api/admin/courses/${encodeURIComponent(courseId)}`),
    enabled: Boolean(courseId) && canWrite,
    retry: false,
  });

  const detailQuery = useQuery({
    queryKey: ['admin-assignment-detail', assignmentId],
    queryFn: () =>
      apiGet<AdminAssignmentDetail>(
        `/api/admin/assignments/${encodeURIComponent(assignmentId!)}`
      ),
    enabled:
      mode === 'edit' &&
      Boolean(assignmentId) &&
      courseQuery.isSuccess &&
      !courseQuery.isFetching,
    retry: false,
  });

  const detail = detailQuery.data;
  const initialDoc = detail?.currentVersion?.contentDoc ?? null;
  const initialName = detail?.currentVersion?.name ?? '';

  const [name, setName] = useState('');
  const [doc, setDoc] = useState<Record<string, unknown> | null>(null);
  const [availableFrom, setAvailableFrom] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [maxAttempts, setMaxAttempts] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [validation, setValidation] = useState('');
  const writeLockRef = useRef(false);
  const [draftAssignmentId, setDraftAssignmentId] = useState<string>();
  const [draftCurrentVersionId, setDraftCurrentVersionId] = useState<string>();
  const draftAssignmentIdRef = useRef<string | undefined>(undefined);
  const draftCurrentVersionIdRef = useRef<string | undefined>(undefined);
  const createDraftForMediaRef = useRef<Promise<
    AssignmentEditorMediaContext | undefined
  > | null>(null);

  useEffect(() => {
    if (mode !== 'edit' || !detail) return;
    setName(initialName);
    setDoc(initialDoc as Record<string, unknown> | null);
    setAvailableFrom(toDateTimeInput(detail.availableFrom));
    setDueAt(toDateTimeInput(detail.dueAt));
    setMaxAttempts(
      detail.maxAttempts == null ? '' : String(detail.maxAttempts)
    );
  }, [mode, detail, initialName, initialDoc]);

  const snapshot = useMemo(
    () =>
      JSON.stringify({
        name,
        doc,
        availableFrom,
        dueAt,
        maxAttempts,
      }),
    [name, doc, availableFrom, dueAt, maxAttempts]
  );
  const initialSnapshot = useMemo(
    () =>
      JSON.stringify({
        name: initialName,
        doc: initialDoc,
        availableFrom: toDateTimeInput(detail?.availableFrom),
        dueAt: toDateTimeInput(detail?.dueAt),
        maxAttempts:
          detail?.maxAttempts == null ? '' : String(detail.maxAttempts),
      }),
    [initialName, initialDoc, detail]
  );
  const dirty =
    mode === 'create'
      ? Boolean(name.trim() || (doc && editorDocHasText(doc))) ||
        snapshot !== initialSnapshot
      : snapshot !== initialSnapshot;
  useUnsavedGuard(dirty, busy);

  const effectiveAssignmentId =
    mode === 'edit' ? assignmentId?.trim() : draftAssignmentId;
  const mediaContext = useMemo(() => {
    if (!effectiveAssignmentId) return undefined;
    return buildDefaultMediaContext(
      { scope: 'admin', courseId, assignmentId: effectiveAssignmentId },
      effectiveAssignmentId
    );
  }, [courseId, effectiveAssignmentId]);

  const ensureMediaContext = useCallback(async (): Promise<
    AssignmentEditorMediaContext | undefined
  > => {
    if (mode !== 'create') return mediaContext;

    const existingAssignmentId =
      draftAssignmentIdRef.current || draftAssignmentId;
    if (existingAssignmentId) {
      return buildDefaultMediaContext(
        { scope: 'admin', courseId, assignmentId: existingAssignmentId },
        existingAssignmentId
      );
    }
    if (createDraftForMediaRef.current) {
      return createDraftForMediaRef.current;
    }
    if (!name.trim()) {
      throw new Error('请先填写作业名称，再上传媒体');
    }
    if (!doc || !editorDocHasText(doc)) {
      throw new Error('请先填写作业正文，再上传媒体');
    }

    const promise = (async () => {
      const created = await apiPost<AdminAssignmentDetail>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/assignments`,
        {
          name,
          contentDoc: doc,
          availableFrom: fromDateTimeInput(availableFrom),
          dueAt: fromDateTimeInput(dueAt),
          maxAttempts: maxAttempts.trim() ? Number(maxAttempts) : null,
          changeNote: changeNote.trim() || null,
        }
      );
      const createdId = createdAssignmentIdFromResponse(created);
      if (!createdId) {
        throw new Error('草稿已创建，但接口未返回有效的作业 ID，无法上传媒体');
      }
      const versionId = createdAssignmentVersionIdFromResponse(created);
      if (!versionId) {
        throw new Error('草稿已创建，但接口未返回有效的当前版本 ID');
      }
      draftAssignmentIdRef.current = createdId;
      draftCurrentVersionIdRef.current = versionId;
      setDraftAssignmentId(createdId);
      setDraftCurrentVersionId(versionId);
      await queryClient.invalidateQueries({
        queryKey: ['admin-course-assignments', courseId],
      });
      toast.success('草稿已创建，正在准备媒体上传');
      return buildDefaultMediaContext(
        { scope: 'admin', courseId, assignmentId: createdId },
        createdId
      );
    })();
    createDraftForMediaRef.current = promise;
    try {
      return await promise;
    } finally {
      if (createDraftForMediaRef.current === promise) {
        createDraftForMediaRef.current = null;
      }
    }
  }, [
    availableFrom,
    courseId,
    doc,
    draftAssignmentId,
    maxAttempts,
    mediaContext,
    mode,
    name,
    changeNote,
    queryClient,
  ]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name,
        contentDoc: doc,
        availableFrom: fromDateTimeInput(availableFrom),
        dueAt: fromDateTimeInput(dueAt),
        maxAttempts: maxAttempts.trim() ? Number(maxAttempts) : null,
        changeNote: changeNote.trim() || null,
      };
      if (mode === 'edit') {
        return apiPatch(
          `/api/admin/assignments/${encodeURIComponent(assignmentId!)}`,
          {
            ...payload,
            expectedCurrentVersionId: detail?.currentVersionId,
          }
        );
      }
      const existingAssignmentId =
        draftAssignmentIdRef.current || draftAssignmentId;
      if (existingAssignmentId) {
        return apiPatch(
          `/api/admin/assignments/${encodeURIComponent(existingAssignmentId)}`,
          {
            ...payload,
            expectedCurrentVersionId:
              draftCurrentVersionIdRef.current || draftCurrentVersionId,
          }
        );
      }
      return apiPost<AdminAssignmentDetail>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/assignments`,
        payload
      );
    },
    onSuccess: async (savedAssignment: unknown) => {
      const targetAssignmentId =
        mode === 'create'
          ? createdAssignmentIdFromResponse(savedAssignment) ||
            draftAssignmentIdRef.current
          : assignmentId?.trim();
      if (mode === 'create' && !targetAssignmentId) {
        toast.error('草稿已创建，但接口未返回有效的作业 ID，无法进入编辑页面');
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: ['admin-course-assignments', courseId],
      });
      if (targetAssignmentId) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ['admin-assignment-detail', targetAssignmentId],
          }),
          queryClient.invalidateQueries({
            queryKey: ['admin-assignment-versions', targetAssignmentId],
          }),
          queryClient.invalidateQueries({
            queryKey: ['admin-assignment-version', targetAssignmentId],
          }),
        ]);
      }
      if (mode === 'create') {
        if (!targetAssignmentId) return;
        toast.success('草稿已创建');
        await navigate({
          to: '/admin/courses/$courseId/assignments/$assignmentId/edit',
          params: { courseId, assignmentId: targetAssignmentId },
          ignoreBlocker: true,
        });
        return;
      }
      toast.success('已保存为新版本');
      // The unsaved-guard blocker still sees the form as dirty right after a
      // successful save (state is not reset, detail not refetched yet), so a
      // plain navigate gets silently blocked. Content is persisted at this
      // point, so this programmatic hop must bypass the guard.
      await navigate({
        to: '/admin/courses/$courseId/assignments',
        params: { courseId },
        ignoreBlocker: true,
      });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
    onSettled: () => {
      writeLockRef.current = false;
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      apiPost(
        `/api/admin/assignments/${encodeURIComponent(assignmentId!)}/publish`,
        {
          expectedCurrentVersionId: detail?.currentVersionId,
        }
      ),
    onSuccess: async () => {
      toast.success('作业已发布');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['admin-course-assignments', courseId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['admin-assignment-detail', assignmentId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['admin-assignment-versions', assignmentId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['admin-assignment-version', assignmentId],
        }),
      ]);
      // Same reason as saveMutation above: bypass the unsaved-guard blocker.
      await navigate({
        to: '/admin/courses/$courseId/assignments',
        params: { courseId },
        ignoreBlocker: true,
      });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
    onSettled: () => {
      writeLockRef.current = false;
    },
  });

  if (permissionsQuery.isPending) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminLoadingState />
      </div>
    );
  }
  if (!canWrite) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminForbiddenState
          title="无作业编辑权限"
          description="当前账号没有编辑作业资源的权限。"
        />
      </div>
    );
  }
  if (courseQuery.isPending || courseQuery.isFetching) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminLoadingState label="正在加载课程" />
      </div>
    );
  }
  if (courseQuery.isError || !courseQuery.data) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        {courseQuery.error instanceof ApiError &&
        courseQuery.error.isForbidden ? (
          <AdminForbiddenState
            title="无权访问课程"
            description="该课程不在当前账号的管理范围内，无法创建或编辑作业。"
          />
        ) : (
          <AdminErrorState
            error={courseQuery.error ?? new Error('课程加载失败')}
            onRetry={() => courseQuery.refetch()}
            retrying={courseQuery.isFetching}
            title="课程加载失败"
          />
        )}
      </div>
    );
  }
  if (mode === 'edit' && (detailQuery.isPending || detailQuery.isFetching)) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminLoadingState label="正在加载作业" />
      </div>
    );
  }
  if (mode === 'edit' && detailQuery.isError) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminErrorState
          error={detailQuery.error}
          onRetry={() => detailQuery.refetch()}
          retrying={detailQuery.isFetching}
        />
      </div>
    );
  }

  const pending = saveMutation.isPending || publishMutation.isPending;

  const submit = (action: 'save' | 'publish') => {
    if (writeLockRef.current || pending) return;
    setValidation('');
    if (!name.trim()) {
      setValidation('作业名称不能为空');
      return;
    }
    if (!doc || !editorDocHasText(doc)) {
      setValidation('作业正文不能为空');
      return;
    }
    if (busy) {
      setValidation('仍有媒体上传未完成，请等待或取消后重试');
      return;
    }
    if (action === 'publish' && mode !== 'edit') {
      setValidation('请先保存草稿，再发布');
      return;
    }
    writeLockRef.current = true;
    if (action === 'save') saveMutation.mutate();
    else publishMutation.mutate();
  };

  const back = (
    <Link
      href={`/admin/courses/${courseId}/assignments`}
      className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
    >
      <ArrowLeft data-icon="inline-start" />
      返回作业列表
    </Link>
  );

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      {back}
      <header>
        <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          管理后台 / 课程作业
        </p>
        <h1 className="mt-2 text-2xl font-semibold">
          {mode === 'create' ? '新建作业' : '编辑作业'}
        </h1>
        <p className="text-muted-foreground mt-2 max-w-3xl text-sm">
          使用富文本编辑器编写正文：支持表格、正文内联图片、视频直传与附件。
          保存生成不可变版本；发布后学员看到发布版本。
        </p>
      </header>

      <div className="max-w-4xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="assignment-name">作业名称</Label>
            <Input
              id="assignment-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={pending}
              maxLength={200}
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
          <div className="flex flex-col gap-2">
            <Label htmlFor="assignment-available-from">
              开放时间（留空立即开放）
            </Label>
            <Input
              id="assignment-available-from"
              type="datetime-local"
              value={availableFrom}
              onChange={(event) => setAvailableFrom(event.target.value)}
              disabled={pending}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="assignment-due-at">截止时间（留空无截止）</Label>
            <Input
              id="assignment-due-at"
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              disabled={pending}
            />
          </div>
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
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <Label>作业正文</Label>
          <AssignmentEditor
            scene="publisher"
            value={doc}
            onChange={setDoc}
            placeholder="输入作业要求、题目、表格或插入媒体…"
            disabled={pending}
            media={mediaContext}
            onEnsureMedia={mode === 'create' ? ensureMediaContext : undefined}
            onBusyChange={setBusy}
          />
          {mode === 'create' ? (
            <p className="text-muted-foreground text-sm">
              首次上传媒体会先创建草稿；保存后进入编辑页面继续修改和发布。
            </p>
          ) : null}
          {validation ? (
            <p className="text-destructive text-sm" role="alert">
              {validation}
            </p>
          ) : null}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={pending || busy}
            onClick={() => submit('save')}
          >
            {saveMutation.isPending ? (
              <LoaderCircle
                className="size-4 animate-spin"
                data-icon="inline-start"
              />
            ) : (
              <Save data-icon="inline-start" />
            )}
            {mode === 'create' && draftAssignmentId
              ? '保存并进入编辑'
              : mode === 'create'
                ? '创建草稿'
                : '保存为新版本'}
          </Button>
          {mode === 'edit' ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending || busy}
              onClick={() => submit('publish')}
            >
              {publishMutation.isPending ? (
                <LoaderCircle
                  className="size-4 animate-spin"
                  data-icon="inline-start"
                />
              ) : (
                <Send data-icon="inline-start" />
              )}
              发布当前版本
            </Button>
          ) : null}
          {busy ? (
            <span className="text-muted-foreground text-sm">
              媒体上传进行中，暂不能保存或发布。
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function isAssignmentVersionConflict(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === 'VERSION_CONFLICT' ||
      error.code === 'ASSIGNMENT_VERSION_CHANGED')
  );
}
