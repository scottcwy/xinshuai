import { useState } from 'react';
import { useForm, type ReactFormExtendedApi } from '@tanstack/react-form';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { Link } from '@/core/i18n/navigation';
import { MAX_ACCESS_DAYS } from '@/lib/access-days';
import { ApiError, apiGet, apiPost, type PageResult } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { adminTableLabels } from '@/components/admin/admin-labels';
import {
  AdminConflictState,
  AdminErrorState,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import { normalizeAdminCourseList, type AdminCourse } from '../-course-types';
import { MediaAssetField } from '../-media-asset-picker';

const PAGE_SIZE = 10;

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
    )
    .refine(
      (value) => value === '' || Number(value) <= MAX_ACCESS_DAYS,
      `资格天数不能超过 ${MAX_ACCESS_DAYS} 天`
    ),
  sortOrder: z
    .string()
    .trim()
    .regex(/^-?\d+$/, '排序必须是整数'),
});

type CourseFormValues = z.infer<typeof courseSchema>;

const EMPTY_COURSE_FORM: CourseFormValues = {
  title: '',
  category: '',
  excerpt: '',
  contentHtml: '',
  coverAssetId: '',
  accessPolicy: 'free',
  accessDays: '',
  sortOrder: '0',
};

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
      title="课程操作失败"
      compact
    />
  );
}

function CoursesPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const isAdmin = permissionsQuery.data?.hasManagementRole('admin') ?? false;
  const canWrite =
    permissionsQuery.data?.hasPermission('courses.write') ?? false;
  const canCreate = isAdmin && canWrite;
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [accessPolicy, setAccessPolicy] = useState('');
  const [isPublished, setIsPublished] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<unknown>(null);

  const listQuery = useQuery({
    queryKey: ['admin-courses', page, search, accessPolicy, isPublished],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (search) params.set('search', search);
      if (accessPolicy) params.set('accessPolicy', accessPolicy);
      if (isPublished) params.set('isPublished', isPublished);
      const result = await apiGet<PageResult<unknown>>(
        `/api/admin/courses?${params}`
      );
      return normalizeAdminCourseList(result);
    },
    placeholderData: keepPreviousData,
    retry: false,
  });

  const createForm = useForm({
    defaultValues: EMPTY_COURSE_FORM,
    validators: { onSubmit: courseSchema },
    onSubmit: async ({ value }) => {
      await createMutation.mutateAsync(coursePayload(value));
    },
  });

  const createMutation = useMutation({
    mutationFn: (value: ReturnType<typeof coursePayload>) =>
      apiPost<AdminCourse>('/api/admin/courses', value),
    onSuccess: () => {
      toast.success('课程已创建');
      setCreateOpen(false);
      setCreateError(null);
      createForm.reset();
      queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
    },
    onError: setCreateError,
  });

  function closeCreateDialog() {
    if (createMutation.isPending) return;
    createMutation.reset();
    setCreateError(null);
    createForm.reset();
    setCreateOpen(false);
  }

  const columns: Column<AdminCourse>[] = [
    {
      id: 'course',
      header: '课程',
      cell: (course) => (
        <div className="max-w-[360px] min-w-[220px]">
          <Link
            href={`/admin/courses/${encodeURIComponent(course.id)}`}
            className="font-medium hover:underline"
          >
            {course.title}
          </Link>
          {course.excerpt && (
            <p className="text-muted-foreground mt-1 truncate text-xs">
              {course.excerpt}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'category',
      header: '分类',
      cell: (course) => course.category.trim() || '—',
    },
    {
      id: 'accessPolicy',
      header: '访问策略',
      cell: (course) => (
        <Badge variant="outline">
          {course.accessPolicy === 'free' ? '免费' : '受限'}
        </Badge>
      ),
    },
    {
      id: 'accessDays',
      header: '资格天数',
      cell: (course) =>
        course.accessPolicy === 'restricted' && course.accessDays != null
          ? `${course.accessDays} 天`
          : '不限制',
    },
    {
      id: 'status',
      header: '状态',
      cell: (course) => (
        <Badge variant={course.isPublished ? 'default' : 'secondary'}>
          {course.isPublished ? '已发布' : '草稿'}
        </Badge>
      ),
    },
    {
      id: 'sortOrder',
      header: '排序',
      cell: (course) => course.sortOrder,
    },
  ];

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台"
        title="课程管理"
        description="管理课程草稿、访问策略、结构内容和发布状态；教师只能查看已分配的课程。"
        action={
          canCreate && (
            <Button
              onClick={() => {
                createMutation.reset();
                setCreateError(null);
                createForm.reset();
                setCreateOpen(true);
              }}
              disabled={createMutation.isPending}
            >
              <Plus data-icon="inline-start" />
              创建课程
            </Button>
          )
        }
      />

      {!canWrite && permissionsQuery.isSuccess && (
        <AdminReadOnlyNotice resource="课程" />
      )}

      {createError !== null && (
        <MutationFeedback
          error={createError}
          onRetry={() => {
            if (createMutation.variables)
              createMutation.mutate(createMutation.variables);
          }}
          onReload={() => {
            createMutation.reset();
            void listQuery.refetch();
          }}
          retrying={createMutation.isPending}
        />
      )}

      <form
        className="grid gap-3 md:grid-cols-[minmax(240px,1fr)_200px_200px_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(searchInput.trim());
          setPage(1);
        }}
      >
        <Input
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="搜索课程标题或分类"
          aria-label="搜索课程标题或分类"
          maxLength={100}
        />
        <Select
          value={accessPolicy || 'all'}
          items={{ all: '全部访问策略', free: '免费', restricted: '受限' }}
          onValueChange={(value) => {
            const next = value ?? 'all';
            setAccessPolicy(next === 'all' ? '' : next);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label="访问策略筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部访问策略</SelectItem>
            <SelectItem value="free">免费</SelectItem>
            <SelectItem value="restricted">受限</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={isPublished || 'all'}
          items={{ all: '全部发布状态', true: '已发布', false: '草稿' }}
          onValueChange={(value) => {
            const next = value ?? 'all';
            setIsPublished(next === 'all' ? '' : next);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label="发布状态筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部发布状态</SelectItem>
            <SelectItem value="true">已发布</SelectItem>
            <SelectItem value="false">草稿</SelectItem>
          </SelectContent>
        </Select>
        <Button type="submit" variant="outline">
          <Search data-icon="inline-start" />
          搜索
        </Button>
      </form>

      <Card>
        <CardContent>
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            total={listQuery.data?.total ?? 0}
            page={page}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            rowKey={(course) => course.id}
            columnPreferenceKey="courses"
            tableLabel="课程列表"
            emptyText="当前没有课程。"
            labels={adminTableLabels}
            onRefresh={() => listQuery.refetch()}
            loading={listQuery.isFetching}
            error={listQuery.error}
          />
        </CardContent>
      </Card>

      <Dialog
        open={createOpen}
        onOpenChange={(open) =>
          open ? setCreateOpen(true) : closeCreateDialog()
        }
      >
        <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>创建课程</DialogTitle>
            <DialogDescription>
              新课程默认保存为草稿，确认内容完整后再单独发布。
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void createForm.handleSubmit();
            }}
          >
            <CourseFormFields
              form={createForm}
              disabled={createMutation.isPending}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeCreateDialog}
              >
                取消
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? '保存中' : '保存草稿'}
              </Button>
            </DialogFooter>
          </form>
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
              name={field.name}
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
            <Label htmlFor={field.name}>课程正文</Label>
            <Textarea
              id={field.name}
              name={field.name}
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
              disabled={disabled}
              rows={5}
            />
            <p className="text-muted-foreground text-xs">
              支持粘贴 HTML 内容，保存后在学员端按富文本展示。
            </p>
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
                items={{ free: '免费', restricted: '受限' }}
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
              placeholder="受限课程可填写"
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

export const Route = createFileRoute('/admin/courses/')({
  component: CoursesPage,
});
