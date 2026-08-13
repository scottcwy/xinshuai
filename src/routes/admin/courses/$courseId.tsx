import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  EyeOff,
  Pencil,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { Link, useRouter } from '@/core/i18n/navigation';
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
import { changedFields } from '@/lib/form-utils';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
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
import { Skeleton } from '@/components/ui/skeleton';

import {
  normalizeAdminChapter,
  normalizeAdminCourse,
  normalizeAdminCourseAssignment,
  normalizeAdminCourseTeacher,
  normalizeAdminLesson,
  type AdminChapter,
  type AdminCourse,
  type AdminLesson,
} from '../-course-types';
import {
  normalizeAdminRole,
  normalizeAdminUser,
  type AdminUser,
} from '../-identity-types';
import {
  ChapterFormFields,
  chapterPayload,
  ChaptersCard,
  chapterSchema,
  emptyChapterForm,
  type ChapterFormValues,
} from './-chapters-section';
import {
  CheckRow,
  mutationError,
  PublishFeedback,
} from './-course-detail-shared';
import {
  CourseEditDialog,
  courseFormValues,
  CourseInfoCards,
  coursePayload,
  courseSchema,
  emptyCourseForm,
} from './-course-info-section';
import {
  emptyLessonForm,
  LessonCreateDialog,
  LessonFormFields,
  lessonPayload,
  lessonSchema,
  type LessonFormValues,
  type LessonPayload,
} from './-lessons-section';

function chapterFormValues(chapter: AdminChapter): ChapterFormValues {
  return {
    title: chapter.title,
    sortOrder: String(chapter.sortOrder),
    unlockDay: String(chapter.unlockDay),
  };
}

function lessonFormValues(lesson: AdminLesson): LessonFormValues {
  return {
    title: lesson.title,
    description: lesson.description ?? '',
    videoAssetId: lesson.videoAssetId ?? '',
    assignmentId: lesson.assignmentId ?? '',
    isRequired: lesson.isRequired,
    sortOrder: String(lesson.sortOrder),
  };
}

type StructureDeleteTarget =
  | { kind: 'chapter'; item: AdminChapter }
  | { kind: 'lesson'; item: AdminLesson }
  | null;

function CourseDetailPage() {
  const { courseId } = Route.useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const isAdmin = permissionsQuery.data?.hasManagementRole('admin') ?? false;
  const canWrite =
    permissionsQuery.data?.hasPermission('courses.write') ?? false;
  const canPublish =
    permissionsQuery.data?.hasPermission('courses.publish') ?? false;
  const canBindTeachers =
    isAdmin &&
    (permissionsQuery.data?.hasPermission('courses.teachers.write') ?? false);
  const canReadTeacherCandidates =
    canBindTeachers &&
    (permissionsQuery.data?.hasPermission('roles.read') ?? false) &&
    (permissionsQuery.data?.hasPermission('users.read') ?? false);
  const canReadAssignments =
    permissionsQuery.data?.hasPermission('assignments.read') ?? false;

  const [editing, setEditing] = useState(false);
  const [lessonChapter, setLessonChapter] = useState<AdminChapter | null>(null);
  const [editingChapter, setEditingChapter] = useState<AdminChapter | null>(
    null
  );
  const [editingLesson, setEditingLesson] = useState<AdminLesson | null>(null);
  const [structureDeleteTarget, setStructureDeleteTarget] =
    useState<StructureDeleteTarget>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [publishError, setPublishError] = useState<unknown>(null);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);
  const [teacherActivityById, setTeacherActivityById] = useState<
    Record<string, boolean>
  >({});
  const [teacherOpen, setTeacherOpen] = useState(false);
  const [teacherCandidateSearch, setTeacherCandidateSearch] = useState('');
  const [debouncedTeacherCandidateSearch, setDebouncedTeacherCandidateSearch] =
    useState('');
  const courseEditValuesRef = useRef<typeof emptyCourseForm | null>(null);
  const chapterEditValuesRef = useRef<ChapterFormValues | null>(null);
  const lessonEditValuesRef = useRef<LessonFormValues | null>(null);

  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedTeacherCandidateSearch(teacherCandidateSearch.trim()),
      300
    );
    return () => clearTimeout(timer);
  }, [teacherCandidateSearch]);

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

  const [chaptersQuery, assignmentsQuery, teachersQuery] = useQueries({
    queries: [
      {
        queryKey: ['admin-course-chapters', courseId],
        queryFn: async () => {
          const result = await apiGet<unknown[]>(
            `/api/admin/courses/${encodeURIComponent(courseId)}/chapters`
          );
          return result.map(normalizeAdminChapter);
        },
        enabled: Boolean(courseId),
        retry: false,
      },
      {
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
        enabled: Boolean(courseId) && canReadAssignments,
        retry: false,
      },
      {
        queryKey: ['admin-course-teachers', courseId],
        queryFn: async () => {
          const result = await apiGet<unknown[]>(
            `/api/admin/courses/${encodeURIComponent(courseId)}/teachers`
          );
          return result.map(normalizeAdminCourseTeacher);
        },
        enabled: Boolean(courseId),
        retry: false,
      },
    ],
  });

  const teacherRoleQuery = useQuery({
    queryKey: ['admin-teacher-role-options'],
    queryFn: async () => {
      const result = await fetchAllPages(
        (page, pageSize) =>
          apiGet<PageResult<unknown>>(
            pageQuery('/api/admin/roles', { page, pageSize })
          ),
        100
      );
      return (
        result.items
          .map(normalizeAdminRole)
          .find((role) => role.name === 'teacher') ?? null
      );
    },
    enabled: Boolean(courseId) && canReadTeacherCandidates && teacherOpen,
    retry: false,
  });

  const teacherCandidatesQuery = useQuery({
    queryKey: [
      'admin-teacher-user-options',
      teacherRoleQuery.data?.id ?? '',
      debouncedTeacherCandidateSearch,
    ],
    queryFn: async () => {
      const roleId = teacherRoleQuery.data?.id;
      if (!roleId) return { items: [] as AdminUser[], total: 0 };
      const result = await fetchAllPages((page, pageSize) => {
        const base = pageQuery('/api/admin/users', {
          page,
          pageSize,
          search: debouncedTeacherCandidateSearch,
        });
        return apiGet<PageResult<unknown>>(
          `${base}&roleId=${encodeURIComponent(roleId)}`
        );
      }, 100);
      return {
        items: result.items.map(normalizeAdminUser),
        total: result.total,
      };
    },
    enabled:
      Boolean(courseId) &&
      canReadTeacherCandidates &&
      teacherOpen &&
      Boolean(teacherRoleQuery.data?.id),
    retry: false,
  });

  useEffect(() => {
    const candidates = teacherCandidatesQuery.data?.items ?? [];
    if (candidates.length === 0) return;

    setTeacherActivityById((current) => {
      let changed = false;
      const next = { ...current };
      for (const candidate of candidates) {
        if (next[candidate.id] === candidate.isActive) continue;
        next[candidate.id] = candidate.isActive;
        changed = true;
      }
      return changed ? next : current;
    });
  }, [teacherCandidatesQuery.data]);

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

  const courseForm = useForm({
    defaultValues: emptyCourseForm,
    validators: { onSubmit: courseSchema },
    onSubmit: async ({ value }) => {
      if (!courseEditValuesRef.current) return;
      const before = coursePayload(courseEditValuesRef.current);
      const after = coursePayload(value);
      const changed = changedFields(before, after);
      if (Object.keys(changed).length === 0) {
        setEditing(false);
        return;
      }
      await updateMutation.mutateAsync(changed);
    },
  });

  const chapterForm = useForm({
    defaultValues: emptyChapterForm,
    validators: { onSubmit: chapterSchema },
    onSubmit: async ({ value }) => {
      await chapterMutation.mutateAsync({
        title: value.title.trim(),
        sortOrder: Number(value.sortOrder),
        unlockDay: Number(value.unlockDay),
      });
    },
  });

  const lessonForm = useForm({
    defaultValues: emptyLessonForm,
    validators: { onSubmit: lessonSchema },
    onSubmit: async ({ value }) => {
      if (!lessonChapter) return;
      await lessonMutation.mutateAsync({
        chapterId: lessonChapter.id,
        title: value.title.trim(),
        description: value.description.trim(),
        videoAssetId: value.videoAssetId.trim() || null,
        assignmentId: value.assignmentId || null,
        isRequired: value.isRequired,
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  const chapterEditForm = useForm({
    defaultValues: emptyChapterForm,
    validators: { onSubmit: chapterSchema },
    onSubmit: async ({ value }) => {
      if (!editingChapter) return;
      if (!chapterEditValuesRef.current) return;
      const before = chapterPayload(chapterEditValuesRef.current);
      const after = chapterPayload(value);
      const changed = changedFields(before, after);
      if (Object.keys(changed).length === 0) {
        setEditingChapter(null);
        return;
      }
      await updateChapterMutation.mutateAsync({
        chapterId: editingChapter.id,
        ...changed,
      });
    },
  });

  const lessonEditForm = useForm({
    defaultValues: emptyLessonForm,
    validators: { onSubmit: lessonSchema },
    onSubmit: async ({ value }) => {
      if (!editingLesson) return;
      if (!lessonEditValuesRef.current) return;
      const before = lessonPayload(lessonEditValuesRef.current);
      const after = lessonPayload(value);
      const changed = changedFields(before, after);
      if (Object.keys(changed).length === 0) {
        setEditingLesson(null);
        return;
      }
      await updateLessonMutation.mutateAsync({
        lessonId: editingLesson.id,
        ...changed,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (value: Partial<ReturnType<typeof coursePayload>>) =>
      apiPatch<unknown>(`/api/admin/courses/${encodeURIComponent(courseId)}`, {
        ...value,
        expectedDraftVersion: courseQuery.data?.draftVersion,
      }),
    onSuccess: () => {
      toast.success('课程已更新');
      setEditing(false);
      courseForm.reset();
      queryClient.invalidateQueries({ queryKey: ['admin-course', courseId] });
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      apiDelete<unknown>(`/api/admin/courses/${encodeURIComponent(courseId)}`, {
        expectedDraftVersion: courseQuery.data?.draftVersion,
      }),
    onSuccess: () => {
      toast.success('课程已删除');
      setDeleteOpen(false);
      router.push('/admin/courses');
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
  });

  const chapterMutation = useMutation({
    mutationFn: (value: {
      title: string;
      sortOrder: number;
      unlockDay: number;
    }) =>
      apiPost<unknown>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/chapters`,
        { ...value, expectedDraftVersion: courseQuery.data?.draftVersion }
      ),
    onSuccess: () => {
      toast.success('章节已创建');
      chapterForm.reset();
      queryClient.invalidateQueries({ queryKey: ['admin-course', courseId] });
      queryClient.invalidateQueries({
        queryKey: ['admin-course-chapters', courseId],
      });
    },
  });

  const lessonMutation = useMutation({
    mutationFn: (value: LessonPayload) => {
      const { chapterId, ...payload } = value;
      return apiPost<unknown>(
        `/api/admin/chapters/${encodeURIComponent(chapterId)}/lessons`,
        { ...payload, expectedDraftVersion: courseQuery.data?.draftVersion }
      );
    },
    onSuccess: (_, value) => {
      toast.success('小节已创建');
      lessonForm.reset();
      setLessonChapter(null);
      invalidateStructure(value.chapterId);
    },
  });

  function invalidateStructure(chapterId?: string) {
    void queryClient.invalidateQueries({
      queryKey: ['admin-course', courseId],
    });
    void queryClient.invalidateQueries({
      queryKey: ['admin-course-chapters', courseId],
    });
    if (chapterId) {
      void queryClient.invalidateQueries({
        queryKey: ['admin-chapter-lessons', chapterId],
      });
    }
  }

  const updateChapterMutation = useMutation({
    mutationFn: (value: {
      chapterId: string;
      title?: string;
      sortOrder?: number;
      unlockDay?: number;
    }) => {
      const { chapterId, ...payload } = value;
      return apiPatch<unknown>(
        `/api/admin/chapters/${encodeURIComponent(chapterId)}`,
        { ...payload, expectedDraftVersion: courseQuery.data?.draftVersion }
      );
    },
    onSuccess: (_, value) => {
      toast.success('章节已更新');
      setEditingChapter(null);
      invalidateStructure(value.chapterId);
    },
  });

  const deleteChapterMutation = useMutation({
    mutationFn: (chapterId: string) =>
      apiDelete<unknown>(
        `/api/admin/chapters/${encodeURIComponent(chapterId)}`,
        {
          expectedDraftVersion: courseQuery.data?.draftVersion,
        }
      ),
    onSuccess: (_, chapterId) => {
      toast.success('章节及其小节已删除');
      setStructureDeleteTarget(null);
      invalidateStructure(chapterId);
    },
  });

  const updateLessonMutation = useMutation({
    mutationFn: (
      value: Partial<Omit<LessonPayload, 'chapterId'>> & { lessonId: string }
    ) => {
      const { lessonId, ...payload } = value;
      return apiPatch<unknown>(
        `/api/admin/lessons/${encodeURIComponent(lessonId)}`,
        { ...payload, expectedDraftVersion: courseQuery.data?.draftVersion }
      );
    },
    onSuccess: () => {
      if (!editingLesson) return;
      toast.success('小节已更新');
      const chapterId = editingLesson.chapterId;
      setEditingLesson(null);
      invalidateStructure(chapterId);
    },
  });

  const deleteLessonMutation = useMutation({
    mutationFn: (target: { lessonId: string; chapterId: string }) =>
      apiDelete<unknown>(
        `/api/admin/lessons/${encodeURIComponent(target.lessonId)}`,
        { expectedDraftVersion: courseQuery.data?.draftVersion }
      ),
    onSuccess: (_, target) => {
      toast.success('小节已删除');
      setStructureDeleteTarget(null);
      invalidateStructure(target.chapterId);
    },
  });

  const teacherMutation = useMutation({
    mutationFn: (value: { teacherUserIds: string[] }) =>
      apiPut<unknown[]>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/teachers`,
        { ...value, expectedDraftVersion: courseQuery.data?.draftVersion }
      ),
    onSuccess: (result) => {
      toast.success('教师绑定已更新');
      setSelectedTeacherIds(
        result.map((item) => normalizeAdminCourseTeacher(item).teacherUserId)
      );
      setTeacherOpen(false);
      queryClient.invalidateQueries({
        queryKey: ['admin-course-teachers', courseId],
      });
      // Teacher binding advances the course draft version, so the cached
      // course (source of expectedDraftVersion for later writes) must
      // refresh too, or the next draft write hits a version conflict.
      queryClient.invalidateQueries({ queryKey: ['admin-course', courseId] });
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      apiPost<unknown>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/publish`,
        { expectedDraftVersion: courseQuery.data?.draftVersion },
        // 发布前会校验课程全部 ready 视频（30 个 × HLS 分片 HEAD），
        // 默认 30s 不够用；120s 覆盖最坏情况。
        { timeoutMs: 120_000 }
      ),
    onSuccess: () => {
      toast.success('课程已发布');
      setPublishError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-course', courseId] });
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: setPublishError,
  });

  const unpublishMutation = useMutation({
    mutationFn: () =>
      apiPost<unknown>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/unpublish`,
        { expectedDraftVersion: courseQuery.data?.draftVersion }
      ),
    onSuccess: () => {
      toast.success('课程已下架，可继续编辑草稿');
      setPublishError(null);
      queryClient.invalidateQueries({ queryKey: ['admin-course', courseId] });
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: setPublishError,
  });

  function openEdit() {
    if (!courseQuery.data) return;
    updateMutation.reset();
    courseEditValuesRef.current = courseFormValues(courseQuery.data);
    setEditing(true);
  }

  function openLesson(chapter: AdminChapter) {
    lessonMutation.reset();
    setLessonChapter(chapter);
  }

  function openChapterEdit(chapter: AdminChapter) {
    updateChapterMutation.reset();
    chapterEditValuesRef.current = chapterFormValues(chapter);
    setEditingChapter(chapter);
  }

  function openLessonEdit(lesson: AdminLesson) {
    updateLessonMutation.reset();
    lessonEditValuesRef.current = lessonFormValues(lesson);
    setEditingLesson(lesson);
  }

  function openTeachers() {
    teacherMutation.reset();
    setTeacherActivityById({});
    setSelectedTeacherIds(
      (teachersQuery.data ?? []).map((teacher) => teacher.teacherUserId)
    );
    setTeacherCandidateSearch('');
    setDebouncedTeacherCandidateSearch('');
    setTeacherOpen(true);
  }

  function toggleTeacher(teacherId: string, checked: boolean) {
    setSelectedTeacherIds((current) => {
      if (checked) return [...new Set([...current, teacherId])];
      return current.filter((id) => id !== teacherId);
    });
  }

  function reloadAll() {
    void courseQuery.refetch();
    void chaptersQuery.refetch();
    void teachersQuery.refetch();
    if (canReadTeacherCandidates && teacherOpen) {
      void teacherRoleQuery.refetch();
      void teacherCandidatesQuery.refetch();
    }
    if (canReadAssignments) void assignmentsQuery.refetch();
    lessonQueries.forEach((query) => void query.refetch());
  }

  const course = courseQuery.data;
  const canEditDraft = canWrite;
  const canBindDraftTeachers = canBindTeachers;
  const rawChapters = chaptersQuery.data ?? [];
  const chapters = rawChapters.map((chapter, index) => ({
    ...chapter,
    lessons: lessonQueries[index]?.data ?? [],
    lessonQuery: lessonQueries[index],
  }));
  const teachers = teachersQuery.data ?? [];
  const teacherCandidates = teacherCandidatesQuery.data?.items ?? [];
  const hasInactiveSelectedTeacher = selectedTeacherIds.some(
    (teacherId) => teacherActivityById[teacherId] === false
  );
  const hasUnknownSelectedTeacher = selectedTeacherIds.some(
    (teacherId) => teacherActivityById[teacherId] === undefined
  );
  const assignments = assignmentsQuery.data?.items ?? [];
  const assignmentSourcePending =
    assignmentsQuery.isPending || assignmentsQuery.isFetching;
  const assignmentSourceError = assignmentsQuery.error;
  const assignmentSourceReady =
    assignmentsQuery.isSuccess && !assignmentsQuery.isFetching;
  const queryError =
    courseQuery.error ??
    chaptersQuery.error ??
    teachersQuery.error ??
    assignmentsQuery.error ??
    lessonQueries.find((query) => query.error)?.error;
  const queryFetching =
    courseQuery.isFetching ||
    chaptersQuery.isFetching ||
    teachersQuery.isFetching ||
    assignmentsQuery.isFetching ||
    lessonQueries.some((query) => query.isFetching);

  if (courseQuery.isPending || courseQuery.isFetching) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <AdminLoadingState />
      </div>
    );
  }

  if (courseQuery.isError || !course) {
    return (
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <Link
          href="/admin/courses"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
        >
          <ArrowLeft data-icon="inline-start" />
          返回课程列表
        </Link>
        {courseQuery.error instanceof ApiError &&
        courseQuery.error.isForbidden ? (
          <AdminForbiddenState
            title="课程不存在或无权查看"
            description="该课程可能已被删除，或不在当前账号的管理范围内。请返回课程列表查看可管理的课程。"
          />
        ) : (
          <AdminErrorState
            error={courseQuery.error ?? new Error('课程不存在')}
            onRetry={() => courseQuery.refetch()}
            retrying={courseQuery.isFetching}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8">
      <Link
        href="/admin/courses"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft data-icon="inline-start" />
        返回课程列表
      </Link>

      <AdminPageHeader
        eyebrow="管理后台 / 学院运营"
        title={course.title}
        description={course.excerpt || '暂无课程简介'}
        action={
          <div className="flex flex-wrap gap-2">
            {canEditDraft && (
              <Button
                variant="outline"
                onClick={openEdit}
                disabled={updateMutation.isPending}
              >
                <Pencil data-icon="inline-start" />
                编辑课程
              </Button>
            )}
            {canPublish &&
              (!course.isPublished || course.hasUnpublishedChanges) && (
                <Button
                  onClick={() => publishMutation.mutate()}
                  disabled={publishMutation.isPending}
                >
                  <Send data-icon="inline-start" />
                  {publishMutation.isPending
                    ? '发布中'
                    : course.isPublished
                      ? '发布草稿更新'
                      : '发布课程'}
                </Button>
              )}
            {canPublish && course.isPublished && (
              <Button
                variant="outline"
                onClick={() => unpublishMutation.mutate()}
                disabled={unpublishMutation.isPending}
              >
                <EyeOff data-icon="inline-start" />
                {unpublishMutation.isPending ? '下架中' : '下架课程'}
              </Button>
            )}
          </div>
        }
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="课程详情" />
      )}

      {queryError && !courseQuery.error && (
        <AdminErrorState
          compact
          error={queryError}
          onRetry={reloadAll}
          retrying={queryFetching}
          title="课程关联数据加载失败"
        />
      )}

      {publishError !== null && (
        <PublishFeedback
          error={publishError}
          onRetry={() => publishMutation.mutate()}
          onReload={() => {
            setPublishError(null);
            reloadAll();
          }}
          retrying={publishMutation.isPending}
        />
      )}

      {updateMutation.error &&
        mutationError(
          updateMutation.error,
          '课程更新失败',
          () =>
            updateMutation.variables &&
            updateMutation.mutate(updateMutation.variables),
          () => {
            updateMutation.reset();
            reloadAll();
          },
          updateMutation.isPending
        )}

      <CourseInfoCards course={course} />

      <ChaptersCard
        canWrite={canEditDraft}
        form={chapterForm}
        mutation={chapterMutation}
        onReload={reloadAll}
        chaptersQuery={chaptersQuery}
        chapters={chapters}
        onOpenLesson={openLesson}
        onEditChapter={openChapterEdit}
        onDeleteChapter={(chapter) =>
          setStructureDeleteTarget({ kind: 'chapter', item: chapter })
        }
        onEditLesson={openLessonEdit}
        onDeleteLesson={(lesson) =>
          setStructureDeleteTarget({ kind: 'lesson', item: lesson })
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">课程作业</CardTitle>
              <CardDescription>
                作业归属当前课程；创建、发布与版本管理在作业管理页完成。
              </CardDescription>
            </div>
            {canReadAssignments && (
              <Button
                variant="outline"
                size="sm"
                render={
                  <Link href={`/admin/courses/${courseId}/assignments`} />
                }
              >
                <Pencil data-icon="inline-start" />
                管理作业
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {assignmentSourcePending && (
              <AdminLoadingState label="正在加载作业" />
            )}
            {!permissionsQuery.isPending &&
              !permissionsQuery.isError &&
              !canReadAssignments && (
                <AdminForbiddenState
                  compact
                  title="无作业读取权限"
                  description="当前账号没有读取作业资源的权限。"
                />
              )}
            {assignmentSourceError && (
              <AdminErrorState
                compact
                error={assignmentSourceError}
                onRetry={() => void assignmentsQuery.refetch()}
                retrying={assignmentSourcePending || queryFetching}
              />
            )}
            {assignmentSourceReady && assignments.length === 0 && (
              <AdminEmptyState
                title="暂无作业"
                description="在作业管理页创建作业后，可以在小节表单中引用。"
              />
            )}
            {assignmentSourceReady && assignments.length > 0 && (
              <div className="flex max-h-80 flex-col gap-2 overflow-auto">
                {assignments.map((assignment) => (
                  <div
                    key={assignment.id}
                    className="min-w-0 rounded-md border p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium break-words">
                        {assignment.name}
                      </p>
                      {assignment.isPublished ? (
                        <Badge>已发布</Badge>
                      ) : (
                        <Badge variant="secondary">未发布</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">教师绑定</CardTitle>
              <CardDescription>
                为本课程选择授课教师，学员端将展示教师名单。
              </CardDescription>
            </div>
            {canBindDraftTeachers && (
              <Button variant="outline" size="sm" onClick={openTeachers}>
                <Pencil data-icon="inline-start" />
                编辑绑定
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {teachersQuery.isPending && (
              <AdminLoadingState label="正在加载教师绑定" />
            )}
            {teachersQuery.isError && (
              <AdminErrorState
                compact
                error={teachersQuery.error}
                onRetry={() => teachersQuery.refetch()}
                retrying={teachersQuery.isFetching}
              />
            )}
            {teachersQuery.isSuccess && teachers.length === 0 && (
              <AdminEmptyState
                title="暂无绑定教师"
                description="需要人工批改的受限课程至少绑定一名教师。"
              />
            )}
            {teachers.length > 0 && (
              <div className="flex flex-col gap-2">
                {teachers.map((teacher) => (
                  <div
                    key={teacher.id}
                    className="min-w-0 rounded-md border p-3"
                  >
                    <p className="font-medium break-words">
                      {teacher.teacherName || '未命名教师'}
                    </p>
                    <p className="text-muted-foreground text-sm break-all">
                      {teacher.teacherEmail || '—'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {course.isPublished ? (
              <CheckCircle2 className="text-primary" />
            ) : (
              <AlertTriangle className="text-primary" />
            )}
            发布前校验
          </CardTitle>
          <CardDescription>
            系统将在发布时检查课程结构、视频状态、批改策略和教师绑定。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <CheckRow
              label="标题和公开简介"
              ready={Boolean(course.title.trim() && course.excerpt.trim())}
            />
            <CheckRow
              label={`章节与小节（${chapters.length} 个章节）`}
              ready={
                chapters.length > 0 &&
                chapters.some((item) => item.lessons.length > 0)
              }
            />
            <CheckRow
              label="人工批改课程使用受限访问策略"
              ready={
                course.accessPolicy === 'restricted' ||
                !chapters.some((item) =>
                  item.lessons.some((lesson) => Boolean(lesson.assignmentId))
                )
              }
            />
            <CheckRow
              label="关联视频已就绪"
              ready={null}
              detail="发布时检查关联视频状态；处理进度可在媒体与运维中查询。"
            />
            <CheckRow
              label="教师绑定"
              ready={null}
              detail="需要人工批改时，将在发布时检查。"
            />
          </div>
          <p className="text-muted-foreground text-xs leading-5">
            校验未通过时会显示具体原因，修改后可再次发布。
          </p>
        </CardContent>
      </Card>

      {canEditDraft && (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Trash2 className="text-destructive" />
              删除课程
            </CardTitle>
            <CardDescription>
              已发布课程需要先下架；删除后会立即停止公开展示和学员访问。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="destructive"
              onClick={() => {
                setDeleteConfirmation('');
                setDeleteOpen(true);
              }}
            >
              删除课程
            </Button>
          </CardContent>
        </Card>
      )}

      <CourseEditDialog
        editing={editing}
        onEditingChange={setEditing}
        form={courseForm}
        mutation={updateMutation}
        initialValues={courseEditValuesRef.current ?? emptyCourseForm}
        onReload={reloadAll}
      />

      <LessonCreateDialog
        lessonChapter={lessonChapter}
        onDismiss={() => setLessonChapter(null)}
        form={lessonForm}
        mutation={lessonMutation}
        assignments={assignments}
        initialValues={emptyLessonForm}
      />

      <Dialog
        open={Boolean(editingChapter)}
        onOpenChange={(open) => {
          if (!updateChapterMutation.isPending && !open) {
            setEditingChapter(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑章节</DialogTitle>
            <DialogDescription>
              修改标题或排序值会产生新的课程草稿版本。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void chapterEditForm.handleSubmit();
            }}
          >
            <ChapterFormFields
              form={chapterEditForm}
              initialValues={chapterEditValuesRef.current ?? emptyChapterForm}
              disabled={updateChapterMutation.isPending}
            />
            {updateChapterMutation.error &&
              mutationError(
                updateChapterMutation.error,
                '章节更新失败',
                () => void chapterEditForm.handleSubmit(),
                reloadAll,
                updateChapterMutation.isPending
              )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingChapter(null)}
              >
                取消
              </Button>
              <Button type="submit" disabled={updateChapterMutation.isPending}>
                {updateChapterMutation.isPending ? '保存中' : '保存章节'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editingLesson)}
        onOpenChange={(open) => {
          if (!updateLessonMutation.isPending && !open) {
            setEditingLesson(null);
          }
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>编辑小节</DialogTitle>
            <DialogDescription>
              更新小节内容、关联资源或排序值。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void lessonEditForm.handleSubmit();
            }}
          >
            <LessonFormFields
              form={lessonEditForm}
              initialValues={lessonEditValuesRef.current ?? emptyLessonForm}
              assignments={assignments}
              disabled={updateLessonMutation.isPending}
            />
            {updateLessonMutation.error &&
              mutationError(
                updateLessonMutation.error,
                '小节更新失败',
                () => void lessonEditForm.handleSubmit(),
                reloadAll,
                updateLessonMutation.isPending
              )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingLesson(null)}
              >
                取消
              </Button>
              <Button type="submit" disabled={updateLessonMutation.isPending}>
                {updateLessonMutation.isPending ? '保存中' : '保存小节'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(structureDeleteTarget)}
        onOpenChange={(open) => {
          if (
            !deleteChapterMutation.isPending &&
            !deleteLessonMutation.isPending &&
            !open
          ) {
            setStructureDeleteTarget(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {structureDeleteTarget?.kind === 'chapter'
                ? '删除章节'
                : '删除小节'}
            </DialogTitle>
            <DialogDescription>
              {structureDeleteTarget?.kind === 'chapter'
                ? `将删除“${structureDeleteTarget.item.title}”及其所有小节；已发布版本不受影响。`
                : `将删除“${structureDeleteTarget?.item.title || ''}”；已发布版本不受影响。`}
            </DialogDescription>
          </DialogHeader>
          {deleteChapterMutation.error &&
            mutationError(
              deleteChapterMutation.error,
              '删除章节失败',
              () => {
                if (structureDeleteTarget?.kind === 'chapter') {
                  deleteChapterMutation.mutate(structureDeleteTarget.item.id);
                }
              },
              reloadAll,
              deleteChapterMutation.isPending
            )}
          {deleteLessonMutation.error &&
            mutationError(
              deleteLessonMutation.error,
              '删除小节失败',
              () => {
                if (structureDeleteTarget?.kind === 'lesson') {
                  deleteLessonMutation.mutate({
                    lessonId: structureDeleteTarget.item.id,
                    chapterId: structureDeleteTarget.item.chapterId,
                  });
                }
              },
              reloadAll,
              deleteLessonMutation.isPending
            )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStructureDeleteTarget(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                deleteChapterMutation.isPending ||
                deleteLessonMutation.isPending
              }
              onClick={() => {
                if (structureDeleteTarget?.kind === 'chapter') {
                  deleteChapterMutation.mutate(structureDeleteTarget.item.id);
                } else if (structureDeleteTarget?.kind === 'lesson') {
                  deleteLessonMutation.mutate({
                    lessonId: structureDeleteTarget.item.id,
                    chapterId: structureDeleteTarget.item.chapterId,
                  });
                }
              }}
            >
              {deleteChapterMutation.isPending || deleteLessonMutation.isPending
                ? '删除中'
                : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleteMutation.isPending) setDeleteOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除课程</DialogTitle>
            <DialogDescription>
              删除“{course.title}”后，课程将停止发布并从课程列表移除。
            </DialogDescription>
          </DialogHeader>
          <div className="bg-destructive/5 border-destructive/30 flex min-w-0 gap-3 rounded-lg border p-3 text-sm">
            <AlertTriangle className="text-destructive mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="font-medium">目标：{course.title}</p>
              <p className="text-muted-foreground mt-1 break-words">
                后果：课程将停止发布并从列表移除，相关学习历史会继续保留。
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="delete-course-confirmation">
              请输入课程标题以确认
            </Label>
            <Input
              id="delete-course-confirmation"
              value={deleteConfirmation}
              onChange={(event) => setDeleteConfirmation(event.target.value)}
            />
          </div>
          {deleteMutation.error &&
            mutationError(
              deleteMutation.error,
              '删除课程失败',
              () => deleteMutation.mutate(),
              () => {
                deleteMutation.reset();
                reloadAll();
              },
              deleteMutation.isPending
            )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={
                deleteMutation.isPending || deleteConfirmation !== course.title
              }
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? '删除中' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={teacherOpen}
        onOpenChange={(open) => {
          if (!teacherMutation.isPending) {
            setTeacherOpen(open);
            if (!open) {
              setSelectedTeacherIds([]);
              setTeacherActivityById({});
              setTeacherCandidateSearch('');
              setDebouncedTeacherCandidateSearch('');
            }
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑教师绑定</DialogTitle>
            <DialogDescription>
              从当前有效角色用户中选择教师；保存会整体替换当前课程绑定。
            </DialogDescription>
          </DialogHeader>
          {!canReadTeacherCandidates && (
            <AdminForbiddenState
              compact
              title="无法读取教师候选列表"
              description="当前账号缺少读取角色和教师用户列表的权限，已停止绑定操作。"
            />
          )}
          {canReadTeacherCandidates && teacherRoleQuery.isPending && (
            <div className="flex flex-col gap-2" role="status" aria-busy="true">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}
          {canReadTeacherCandidates && teacherRoleQuery.isError && (
            <AdminErrorState
              compact
              error={teacherRoleQuery.error}
              onRetry={() => teacherRoleQuery.refetch()}
              retrying={teacherRoleQuery.isFetching}
              title="教师角色加载失败"
            />
          )}
          {canReadTeacherCandidates &&
            teacherRoleQuery.isSuccess &&
            !teacherRoleQuery.data && (
              <AdminEmptyState
                title="未找到教师角色"
                description="当前没有可用于绑定课程的教师角色。"
              />
            )}
          {canReadTeacherCandidates && teacherRoleQuery.data && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="teacher-candidate-search">搜索教师</Label>
              <Input
                id="teacher-candidate-search"
                value={teacherCandidateSearch}
                onChange={(event) =>
                  setTeacherCandidateSearch(event.target.value)
                }
                placeholder="按姓名或邮箱搜索"
                disabled={teacherMutation.isPending}
              />
              {teacherCandidatesQuery.isSuccess && (
                <p className="text-muted-foreground text-xs" aria-live="polite">
                  共 {teacherCandidatesQuery.data.total} 位候选教师
                </p>
              )}
            </div>
          )}
          {canReadTeacherCandidates &&
            teacherRoleQuery.data &&
            teacherCandidatesQuery.isPending && (
              <div
                className="flex flex-col gap-2"
                role="status"
                aria-busy="true"
              >
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            )}
          {canReadTeacherCandidates && teacherCandidatesQuery.isError && (
            <AdminErrorState
              compact
              error={teacherCandidatesQuery.error}
              onRetry={() => teacherCandidatesQuery.refetch()}
              retrying={teacherCandidatesQuery.isFetching}
              title="候选教师加载失败"
            />
          )}
          {canReadTeacherCandidates &&
            teacherCandidatesQuery.isSuccess &&
            teacherCandidates.length === 0 && (
              <AdminEmptyState
                title="暂无可绑定教师"
                description="当前没有拥有有效教师角色的用户。"
              />
            )}
          {canReadTeacherCandidates &&
            teacherCandidatesQuery.isSuccess &&
            teacherCandidates.length > 0 && (
              <div
                className="flex max-h-80 flex-col gap-3 overflow-y-auto rounded-md border p-3"
                role="group"
                aria-label="教师候选列表"
              >
                {teacherCandidates.map((teacher) => {
                  const checked = selectedTeacherIds.includes(teacher.id);
                  return (
                    <label
                      key={teacher.id}
                      className="flex min-w-0 cursor-pointer items-start gap-3"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(next) =>
                          toggleTeacher(teacher.id, next === true)
                        }
                        disabled={
                          teacherMutation.isPending ||
                          (!teacher.isActive && !checked)
                        }
                        aria-label={`选择教师 ${teacher.name || teacher.email}`}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium break-words">
                          {teacher.name || '未命名教师'}
                        </span>
                        <span className="text-muted-foreground block text-xs break-all">
                          {teacher.email}
                        </span>
                        <Badge
                          className="mt-1"
                          variant={teacher.isActive ? 'outline' : 'secondary'}
                        >
                          {teacher.isActive ? '可绑定' : '已禁用'}
                        </Badge>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          {hasInactiveSelectedTeacher && (
            <p className="text-destructive text-sm" role="alert">
              已选绑定中包含已禁用教师，请取消选择后再保存。
            </p>
          )}
          {hasUnknownSelectedTeacher && !hasInactiveSelectedTeacher && (
            <p className="text-muted-foreground text-sm" role="status">
              已选教师状态尚未确认，请等待候选列表加载完成后再保存。
            </p>
          )}
          {teacherMutation.error &&
            mutationError(
              teacherMutation.error,
              '教师绑定失败',
              () =>
                teacherMutation.variables &&
                teacherMutation.mutate(teacherMutation.variables),
              () => {
                teacherMutation.reset();
                reloadAll();
              },
              teacherMutation.isPending
            )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setTeacherOpen(false);
                setSelectedTeacherIds([]);
                setTeacherActivityById({});
                setTeacherCandidateSearch('');
                setDebouncedTeacherCandidateSearch('');
              }}
              disabled={teacherMutation.isPending}
            >
              取消
            </Button>
            <Button
              disabled={
                teacherMutation.isPending ||
                !canReadTeacherCandidates ||
                !teacherRoleQuery.data ||
                !teacherCandidatesQuery.isSuccess ||
                hasInactiveSelectedTeacher ||
                hasUnknownSelectedTeacher
              }
              onClick={() =>
                teacherMutation.mutate({
                  teacherUserIds: selectedTeacherIds,
                })
              }
            >
              {teacherMutation.isPending ? '保存中' : '保存绑定'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const Route = createFileRoute('/admin/courses/$courseId')({
  component: CourseDetailPage,
});
