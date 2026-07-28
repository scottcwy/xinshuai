import { useEffect, useState } from 'react';
import { useForm, type ReactFormExtendedApi } from '@tanstack/react-form';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  EyeOff,
  Pencil,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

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
import { TextField } from '@/components/form-field';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

import {
  normalizeAdminChapter,
  normalizeAdminCourse,
  normalizeAdminCourseAssignment,
  normalizeAdminCourseTeacher,
  normalizeAdminLesson,
  type AdminChapter,
  type AdminCourse,
  type AdminCourseAssignment,
  type AdminCourseTeacher,
  type AdminLesson,
} from '../-course-types';
import {
  normalizeAdminRole,
  normalizeAdminUser,
  type AdminUser,
} from '../-identity-types';
import { MediaAssetField, MediaAssetPicker } from '../-media-asset-picker';

const courseSchema = z.object({
  title: z.string().trim().min(1, '请输入课程标题'),
  category: z.string(),
  excerpt: z.string(),
  contentHtml: z.string(),
  coverAssetId: z.string(),
  accessPolicy: z.enum(['free', 'restricted']),
  accessDays: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^\d+$/.test(value),
      '资格天数必须是正整数或留空'
    )
    .refine(
      (value) => value === '' || Number(value) > 0,
      '资格天数必须是正整数'
    ),
  sortOrder: z
    .string()
    .trim()
    .regex(/^-?\d+$/, '排序必须是整数'),
});

const chapterSchema = z.object({
  title: z.string().trim().min(1, '请输入章节标题'),
  sortOrder: z
    .string()
    .trim()
    .regex(/^-?\d+$/, '排序必须是整数'),
});

const lessonSchema = z.object({
  title: z.string().trim().min(1, '请输入小节标题'),
  description: z.string(),
  videoAssetId: z.string(),
  assignmentId: z.string(),
  isRequired: z.boolean(),
  sortOrder: z
    .string()
    .trim()
    .regex(/^-?\d+$/, '排序必须是整数'),
});

type CourseFormValues = z.infer<typeof courseSchema>;
type ChapterFormValues = z.infer<typeof chapterSchema>;
type LessonFormValues = z.infer<typeof lessonSchema>;

type LessonPayload = {
  chapterId: string;
  title: string;
  description: string;
  videoAssetId: string | null;
  assignmentId: string | null;
  isRequired: boolean;
  sortOrder: number;
};

type DashboardForm<T> = ReactFormExtendedApi<
  T,
  any,
  any,
  any,
  any,
  any,
  any,
  any,
  any,
  any,
  any,
  any
>;

type DashboardMutation<TVariables> = UseMutationResult<
  unknown,
  Error,
  TVariables,
  unknown
>;

const emptyCourseForm: CourseFormValues = {
  title: '',
  category: '',
  excerpt: '',
  contentHtml: '',
  coverAssetId: '',
  accessPolicy: 'free',
  accessDays: '',
  sortOrder: '0',
};

const emptyChapterForm: ChapterFormValues = { title: '', sortOrder: '0' };

const emptyLessonForm: LessonFormValues = {
  title: '',
  description: '',
  videoAssetId: '',
  assignmentId: '',
  isRequired: true,
  sortOrder: '0',
};

function courseFormValues(course: AdminCourse): CourseFormValues {
  return {
    title: course.title,
    category: course.category,
    excerpt: course.excerpt,
    contentHtml: course.contentHtml,
    coverAssetId: course.coverAssetId ?? '',
    accessPolicy: course.accessPolicy,
    accessDays: course.accessDays == null ? '' : String(course.accessDays),
    sortOrder: String(course.sortOrder),
  };
}

function coursePayload(value: CourseFormValues) {
  return {
    title: value.title.trim(),
    category: value.category.trim(),
    excerpt: value.excerpt.trim(),
    contentHtml: value.contentHtml,
    coverAssetId: value.coverAssetId.trim() || null,
    accessPolicy: value.accessPolicy,
    accessDays: value.accessDays.trim() ? Number(value.accessDays) : null,
    sortOrder: Number(value.sortOrder),
  };
}

function chapterFormValues(chapter: AdminChapter): ChapterFormValues {
  return { title: chapter.title, sortOrder: String(chapter.sortOrder) };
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
      await updateMutation.mutateAsync(coursePayload(value));
    },
  });

  const chapterForm = useForm({
    defaultValues: emptyChapterForm,
    validators: { onSubmit: chapterSchema },
    onSubmit: async ({ value }) => {
      await chapterMutation.mutateAsync({
        title: value.title.trim(),
        sortOrder: Number(value.sortOrder),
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
      await updateChapterMutation.mutateAsync({
        chapterId: editingChapter.id,
        title: value.title.trim(),
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  const lessonEditForm = useForm({
    defaultValues: emptyLessonForm,
    validators: { onSubmit: lessonSchema },
    onSubmit: async ({ value }) => {
      if (!editingLesson) return;
      await updateLessonMutation.mutateAsync({
        lessonId: editingLesson.id,
        title: value.title.trim(),
        description: value.description.trim(),
        videoAssetId: value.videoAssetId.trim() || null,
        assignmentId: value.assignmentId || null,
        isRequired: value.isRequired,
        sortOrder: Number(value.sortOrder),
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (value: ReturnType<typeof coursePayload>) =>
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
    mutationFn: (value: { title: string; sortOrder: number }) =>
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
    onSuccess: () => {
      toast.success('小节已创建');
      lessonForm.reset();
      setLessonChapter(null);
      queryClient.invalidateQueries({ queryKey: ['admin-course', courseId] });
      queryClient.invalidateQueries({
        queryKey: ['admin-course-chapters', courseId],
      });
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
      title: string;
      sortOrder: number;
    }) =>
      apiPatch<unknown>(
        `/api/admin/chapters/${encodeURIComponent(value.chapterId)}`,
        {
          title: value.title,
          sortOrder: value.sortOrder,
          expectedDraftVersion: courseQuery.data?.draftVersion,
        }
      ),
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
        { expectedDraftVersion: courseQuery.data?.draftVersion }
      ),
    onSuccess: (_, chapterId) => {
      toast.success('章节及其小节已删除');
      setStructureDeleteTarget(null);
      invalidateStructure(chapterId);
    },
  });

  const updateLessonMutation = useMutation({
    mutationFn: (
      value: Omit<LessonPayload, 'chapterId'> & { lessonId: string }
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
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      apiPost<unknown>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/publish`,
        { expectedDraftVersion: courseQuery.data?.draftVersion }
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
    courseForm.reset(courseFormValues(courseQuery.data));
    setEditing(true);
  }

  function openLesson(chapter: AdminChapter) {
    lessonMutation.reset();
    lessonForm.reset(emptyLessonForm);
    setLessonChapter(chapter);
  }

  function openChapterEdit(chapter: AdminChapter) {
    updateChapterMutation.reset();
    chapterEditForm.reset(chapterFormValues(chapter));
    setEditingChapter(chapter);
  }

  function openLessonEdit(lesson: AdminLesson) {
    updateLessonMutation.reset();
    lessonEditForm.reset(lessonFormValues(lesson));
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
  const assignmentSourcePending = assignmentsQuery.isPending;
  const assignmentSourceError = assignmentsQuery.error;
  const assignmentSourceReady = assignmentsQuery.isSuccess;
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

  if (courseQuery.isPending) {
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
        <AdminErrorState
          error={courseQuery.error ?? new Error('课程不存在')}
          onRetry={() => courseQuery.refetch()}
          retrying={courseQuery.isFetching}
        />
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

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">课程属性</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-[120px_1fr]">
              <dt className="text-muted-foreground">分类</dt>
              <dd className="min-w-0 break-words">{course.category || '—'}</dd>
              <dt className="text-muted-foreground">封面资产</dt>
              <dd className="min-w-0 font-mono text-xs break-all">
                {course.coverAssetId || '—'}
              </dd>
              <dt className="text-muted-foreground">访问策略</dt>
              <dd>
                <Badge variant="outline">
                  {course.accessPolicy === 'free' ? '免费' : '受限'}
                </Badge>
              </dd>
              <dt className="text-muted-foreground">资格天数</dt>
              <dd>
                {course.accessPolicy === 'restricted' &&
                course.accessDays != null
                  ? `${course.accessDays} 天`
                  : '不限制'}
              </dd>
              <dt className="text-muted-foreground">发布状态</dt>
              <dd>
                <Badge variant={course.isPublished ? 'default' : 'secondary'}>
                  {course.isPublished ? '已发布' : '草稿'}
                </Badge>
              </dd>
              <dt className="text-muted-foreground">排序</dt>
              <dd>{course.sortOrder}</dd>
              <dt className="text-muted-foreground">最后更新</dt>
              <dd>{formatDate(course.updatedAt)}</dd>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">课程正文</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground max-h-48 overflow-auto text-sm leading-6 whitespace-pre-wrap">
              {course.contentHtml || '暂无正文内容。'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-base">章节与小节</CardTitle>
            <CardDescription>
              支持新增、编辑、软删除和通过排序值调整顺序；视频只记录已有
              assetId。
            </CardDescription>
          </div>
          {canEditDraft && (
            <ChapterCreateForm
              form={chapterForm}
              mutation={chapterMutation}
              onReload={reloadAll}
            />
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {chaptersQuery.isPending && (
            <AdminLoadingState label="正在加载章节" />
          )}
          {chaptersQuery.isError && (
            <AdminErrorState
              compact
              error={chaptersQuery.error}
              onRetry={() => chaptersQuery.refetch()}
              retrying={chaptersQuery.isFetching}
            />
          )}
          {chaptersQuery.isSuccess && chapters.length === 0 && (
            <AdminEmptyState
              title="暂无章节"
              description="课程至少需要一个章节和一个小节才能发布。"
            />
          )}
          {chapters.map((chapter) => (
            <div key={chapter.id} className="min-w-0 rounded-lg border p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-medium break-words">{chapter.title}</h3>
                  <p className="text-muted-foreground mt-1 font-mono text-xs break-all">
                    {chapter.id}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Badge variant="outline">排序 {chapter.sortOrder}</Badge>
                  {canEditDraft && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="编辑章节"
                        title="编辑章节"
                        onClick={() => openChapterEdit(chapter)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="删除章节"
                        title="删除章节"
                        onClick={() =>
                          setStructureDeleteTarget({
                            kind: 'chapter',
                            item: chapter,
                          })
                        }
                      >
                        <Trash2 />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openLesson(chapter)}
                      >
                        <Plus data-icon="inline-start" />
                        新增小节
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {chapter.lessonQuery?.isPending && (
                <div className="mt-4 space-y-2" role="status" aria-busy="true">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              )}
              {chapter.lessonQuery?.isError && (
                <div className="mt-4">
                  <AdminErrorState
                    compact
                    error={chapter.lessonQuery.error}
                    onRetry={() => chapter.lessonQuery?.refetch()}
                    retrying={chapter.lessonQuery.isFetching}
                    title="加载小节失败"
                  />
                </div>
              )}
              {chapter.lessonQuery?.isSuccess &&
                chapter.lessons.length === 0 && (
                  <p className="text-muted-foreground mt-4 text-sm">
                    暂无小节。
                  </p>
                )}
              {chapter.lessonQuery?.isSuccess && chapter.lessons.length > 0 && (
                <div className="mt-4 flex flex-col gap-2">
                  {chapter.lessons.map((lesson) => (
                    <div
                      key={lesson.id}
                      className="bg-muted/20 flex min-w-0 flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="font-medium break-words">
                          {lesson.title}
                        </p>
                        <p className="text-muted-foreground mt-1 text-sm break-words">
                          {lesson.description || '暂无描述'}
                        </p>
                      </div>
                      <div className="flex min-w-0 shrink-0 items-start gap-2">
                        <dl className="grid min-w-0 gap-1 text-xs sm:text-right">
                          <div>
                            <dt className="text-muted-foreground inline">
                              视频：{' '}
                            </dt>
                            <dd className="inline font-mono break-all">
                              {lesson.videoAssetId || '无'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground inline">
                              作业：{' '}
                            </dt>
                            <dd className="inline font-mono break-all">
                              {lesson.assignmentId || '无'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground inline">
                              必修：{' '}
                            </dt>
                            <dd className="inline">
                              {lesson.isRequired ? '是' : '否'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground inline">
                              排序：{' '}
                            </dt>
                            <dd className="inline">{lesson.sortOrder}</dd>
                          </div>
                        </dl>
                        {canEditDraft && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="编辑小节"
                              title="编辑小节"
                              onClick={() => openLessonEdit(lesson)}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="删除小节"
                              title="删除小节"
                              onClick={() =>
                                setStructureDeleteTarget({
                                  kind: 'lesson',
                                  item: lesson,
                                })
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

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
                    <p className="text-muted-foreground mt-1 font-mono text-xs break-all">
                      {assignment.id}
                    </p>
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
                后端没有教师全量选择接口；当前使用已有 teacher user ID
                进行整体替换。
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
                    <p className="mt-1 font-mono text-xs break-all">
                      {teacher.teacherUserId}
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
            发布请求由后端执行结构、视频
            ready、人工批改策略和教师绑定校验；前端不复制业务状态机。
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
              label="人工批改课程使用 restricted 策略"
              ready={
                course.accessPolicy === 'restricted' ||
                !chapters.some((item) =>
                  item.lessons.some((lesson) => Boolean(lesson.assignmentId))
                )
              }
            />
            <CheckRow
              label="关联视频 ready"
              ready={null}
              detail="由发布接口检查关联视频是否为 ready；媒体任务状态可在媒体与运维中查询。"
            />
            <CheckRow
              label="教师绑定"
              ready={null}
              detail="需要人工批改时由发布接口检查。"
            />
          </div>
          <p className="text-muted-foreground text-xs leading-5">
            后端发布失败可能返回
            COURSE_INCOMPLETE、MEDIA_NOT_READY、FREE_COURSE_REVIEW_FORBIDDEN 或
            TEACHER_REQUIRED；页面会保留原错误码和 message。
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
              删除是软删除，并会立即停止公开展示和学员访问。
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

      <Dialog
        open={editing}
        onOpenChange={(open) => {
          if (!updateMutation.isPending) setEditing(open);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>编辑课程</DialogTitle>
            <DialogDescription>保存课程草稿不会自动发布。</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void courseForm.handleSubmit();
            }}
          >
            <CourseFormFields
              form={courseForm}
              disabled={updateMutation.isPending}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? '保存中' : '保存草稿'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(lessonChapter)}
        onOpenChange={(open) => {
          if (!lessonMutation.isPending && !open) setLessonChapter(null);
        }}
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>新增小节</DialogTitle>
            <DialogDescription>
              {lessonChapter?.title} · 保存后可在课程结构中查看。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void lessonForm.handleSubmit();
            }}
          >
            <LessonFormFields
              form={lessonForm}
              assignments={assignments}
              disabled={lessonMutation.isPending}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLessonChapter(null)}
              >
                取消
              </Button>
              <Button type="submit" disabled={lessonMutation.isPending}>
                {lessonMutation.isPending ? '保存中' : '保存小节'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
                ? `将软删除“${structureDeleteTarget.item.title}”及其所有小节；已发布快照不受影响。`
                : `将软删除“${structureDeleteTarget?.item.title || ''}”；已发布快照不受影响。`}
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
              此操作会软删除“{course.title}”，停止发布并从课程列表移除。
            </DialogDescription>
          </DialogHeader>
          <div className="bg-destructive/5 border-destructive/30 flex min-w-0 gap-3 rounded-lg border p-3 text-sm">
            <AlertTriangle className="text-destructive mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="font-medium">目标：{course.title}</p>
              <p className="text-muted-foreground mt-1 break-words">
                后果：课程被软删除，已发布状态会被关闭，相关历史不会被物理删除。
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
              {deleteMutation.isPending ? '删除中' : '确认软删除'}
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
                title="未找到 teacher 角色"
                description="后端角色注册表没有返回可用于绑定的 teacher 角色。"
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
                placeholder="按姓名、邮箱或用户 ID 搜索"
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
                description="当前没有拥有有效 teacher 角色的用户。"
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
                        <span className="text-muted-foreground block font-mono text-xs break-all">
                          {teacher.id}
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

function CourseFormFields({
  form,
  disabled,
}: {
  form: DashboardForm<CourseFormValues>;
  disabled: boolean;
}) {
  return (
    <>
      <form.Field name="title">
        {(field) => (
          <TextField
            field={field}
            label="课程标题"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="category">
        {(field) => (
          <TextField field={field} label="分类" disabled={disabled} />
        )}
      </form.Field>
      <form.Field name="excerpt">
        {(field) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor={field.name}>公开简介</Label>
            <Textarea
              id={field.name}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
              disabled={disabled}
              rows={3}
            />
          </div>
        )}
      </form.Field>
      <form.Field name="contentHtml">
        {(field) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor={field.name}>正文 HTML</Label>
            <Textarea
              id={field.name}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
              disabled={disabled}
              rows={5}
            />
          </div>
        )}
      </form.Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="accessPolicy">
          {(field) => (
            <div className="flex flex-col gap-2">
              <Label htmlFor={field.name}>访问策略</Label>
              <Select
                value={field.state.value}
                onValueChange={(value) =>
                  field.handleChange(value as 'free' | 'restricted')
                }
                disabled={disabled}
              >
                <SelectTrigger id={field.name} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">免费</SelectItem>
                  <SelectItem value="restricted">受限</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>
        <form.Field name="accessDays">
          {(field) => (
            <TextField
              field={field}
              label="资格天数"
              type="number"
              disabled={disabled}
            />
          )}
        </form.Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="coverAssetId">
          {(field) => (
            <MediaAssetField
              field={field}
              label="封面图片资产"
              kind="image"
              disabled={disabled}
            />
          )}
        </form.Field>
        <form.Field name="sortOrder">
          {(field) => (
            <TextField
              field={field}
              label="排序"
              type="number"
              disabled={disabled}
            />
          )}
        </form.Field>
      </div>
    </>
  );
}

function ChapterFormFields({
  form,
  disabled,
}: {
  form: DashboardForm<ChapterFormValues>;
  disabled: boolean;
}) {
  return (
    <>
      <form.Field name="title">
        {(field) => (
          <TextField
            field={field}
            label="章节标题"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="sortOrder">
        {(field) => (
          <TextField
            field={field}
            label="排序"
            type="number"
            disabled={disabled}
          />
        )}
      </form.Field>
    </>
  );
}

function ChapterCreateForm({
  form,
  mutation,
  onReload,
}: {
  form: DashboardForm<ChapterFormValues>;
  mutation: DashboardMutation<{ title: string; sortOrder: number }>;
  onReload: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) setOpen(next);
      }}
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          mutation.reset();
          form.reset();
          setOpen(true);
        }}
      >
        <Plus data-icon="inline-start" />
        新增章节
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>新增章节</DialogTitle>
          <DialogDescription>
            创建后可继续新增小节，并通过排序值调整章节顺序。
          </DialogDescription>
        </DialogHeader>
        {mutation.error &&
          mutationError(
            mutation.error,
            '章节创建失败',
            () => mutation.variables && mutation.mutate(mutation.variables),
            () => {
              mutation.reset();
              onReload();
            },
            mutation.isPending
          )}
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void form.handleSubmit();
          }}
        >
          <ChapterFormFields form={form} disabled={mutation.isPending} />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? '保存中' : '保存章节'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LessonFormFields({
  form,
  assignments,
  disabled,
}: {
  form: DashboardForm<LessonFormValues>;
  assignments: AdminCourseAssignment[];
  disabled: boolean;
}) {
  return (
    <>
      <form.Field name="title">
        {(field) => (
          <TextField
            field={field}
            label="小节标题"
            required
            disabled={disabled}
          />
        )}
      </form.Field>
      <form.Field name="description">
        {(field) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor={field.name}>小节描述</Label>
            <Textarea
              id={field.name}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
              disabled={disabled}
              rows={3}
            />
          </div>
        )}
      </form.Field>
      <form.Field name="videoAssetId">
        {(field) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor={field.name}>视频资产</Label>
            <MediaAssetPicker
              value={field.state.value || null}
              onChange={(assetId) => field.handleChange(assetId ?? '')}
              disabled={disabled}
            />
            <p className="text-muted-foreground text-xs leading-5">
              可留空；选择器只读取已就绪视频，保存时提交媒体资产 ID。
            </p>
          </div>
        )}
      </form.Field>
      <form.Field name="assignmentId">
        {(field) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor={field.name}>引用作业</Label>
            <Select
              value={field.state.value || 'none'}
              onValueChange={(value) =>
                field.handleChange(value && value !== 'none' ? value : '')
              }
              disabled={disabled}
            >
              <SelectTrigger id={field.name} className="w-full">
                <SelectValue placeholder="不关联作业" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">不关联作业</SelectItem>
                {assignments.map((assignment) => (
                  <SelectItem key={assignment.id} value={assignment.id}>
                    {assignment.name} · {assignment.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </form.Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="isRequired">
          {(field) => (
            <div className="flex flex-col gap-2">
              <Label htmlFor={field.name}>是否必修</Label>
              <Select
                value={field.state.value ? 'yes' : 'no'}
                onValueChange={(value) => field.handleChange(value === 'yes')}
                disabled={disabled}
              >
                <SelectTrigger id={field.name} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">必修</SelectItem>
                  <SelectItem value="no">选修</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>
        <form.Field name="sortOrder">
          {(field) => (
            <TextField
              field={field}
              label="排序"
              type="number"
              disabled={disabled}
            />
          )}
        </form.Field>
      </div>
    </>
  );
}

function CheckRow({
  label,
  ready,
  detail,
}: {
  label: string;
  ready: boolean | null;
  detail?: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-md border p-3 text-sm">
      {ready === true ? (
        <CheckCircle2 className="text-primary mt-0.5 shrink-0" />
      ) : (
        <AlertTriangle className="text-primary mt-0.5 shrink-0" />
      )}
      <div className="min-w-0">
        <p className="font-medium break-words">{label}</p>
        <p className="text-muted-foreground mt-1 break-words">
          {detail ??
            (ready === true
              ? '已满足本地可推导条件'
              : ready === false
                ? '发布前需要补充'
                : '由后端发布接口检查')}
        </p>
      </div>
    </div>
  );
}

function PublishFeedback({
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
  const code =
    error instanceof ApiError ? String(error.code) : 'INTERNAL_ERROR';
  const knownCodes = [
    'COURSE_INCOMPLETE',
    'MEDIA_NOT_READY',
    'FREE_COURSE_REVIEW_FORBIDDEN',
    'TEACHER_REQUIRED',
  ];
  if (error instanceof ApiError && error.isConflict) {
    return (
      <div className="flex flex-col gap-2">
        <AdminConflictState
          message={error.message}
          onReload={onReload}
          retrying={retrying}
        />
        <div className="flex flex-wrap gap-2">
          {knownCodes.includes(code) && <Badge variant="outline">{code}</Badge>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {knownCodes.includes(code) && (
        <Badge className="w-fit" variant="outline">
          发布校验：{code}
        </Badge>
      )}
      {mutationError(error, '课程发布失败', onRetry, onReload, retrying)}
    </div>
  );
}

export const Route = createFileRoute('/admin/courses/$courseId')({
  component: CourseDetailPage,
});
