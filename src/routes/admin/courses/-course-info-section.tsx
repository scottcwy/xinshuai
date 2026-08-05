import { useEffect } from 'react';
import { z } from 'zod';

import { MAX_ACCESS_DAYS } from '@/lib/access-days';
import { htmlToPlainText } from '@/lib/utils';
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
import { Textarea } from '@/components/ui/textarea';

import type { AdminCourse } from '../-course-types';
import { MediaAssetField } from '../-media-asset-picker';
import {
  formatDate,
  mutationError,
  type DashboardForm,
  type DashboardMutation,
} from './-course-detail-shared';

export const courseSchema = z.object({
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

export type CourseFormValues = z.infer<typeof courseSchema>;

export const emptyCourseForm: CourseFormValues = {
  title: '',
  category: '',
  excerpt: '',
  contentHtml: '',
  coverAssetId: '',
  accessPolicy: 'free',
  accessDays: '',
  sortOrder: '0',
};

export function courseFormValues(course: AdminCourse): CourseFormValues {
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

export function coursePayload(value: CourseFormValues) {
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

export type CourseForm = DashboardForm<CourseFormValues, typeof courseSchema>;

export function CourseInfoCards({ course }: { course: AdminCourse }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">课程属性</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-[120px_1fr]">
            <dt className="text-muted-foreground">分类</dt>
            <dd className="min-w-0 break-words">{course.category || '—'}</dd>
            <dt className="text-muted-foreground">封面图片</dt>
            <dd className="min-w-0">
              {course.coverAssetId ? '已设置' : '未设置'}
            </dd>
            <dt className="text-muted-foreground">访问策略</dt>
            <dd>
              <Badge variant="outline">
                {course.accessPolicy === 'free' ? '免费' : '受限'}
              </Badge>
            </dd>
            <dt className="text-muted-foreground">资格天数</dt>
            <dd>
              {course.accessPolicy === 'restricted' && course.accessDays != null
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
          <CardTitle className="text-base">正文预览</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground max-h-48 overflow-auto text-sm leading-6">
            {htmlToPlainText(course.contentHtml) || '暂无正文内容。'}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export function CourseEditDialog({
  editing,
  onEditingChange,
  form,
  mutation,
  initialValues,
  onReload,
}: {
  editing: boolean;
  onEditingChange: (open: boolean) => void;
  form: CourseForm;
  mutation: DashboardMutation<Partial<ReturnType<typeof coursePayload>>>;
  initialValues: CourseFormValues;
  onReload: () => void;
}) {
  return (
    <Dialog
      open={editing}
      onOpenChange={(open) => {
        if (!mutation.isPending) onEditingChange(open);
      }}
    >
      <DialogContent className="max-h-[min(760px,calc(100vh-2rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>编辑课程</DialogTitle>
          <DialogDescription>保存课程草稿不会自动发布。</DialogDescription>
        </DialogHeader>
        {mutation.error &&
          mutationError(
            mutation.error,
            '课程更新失败',
            () => {
              if (mutation.variables) mutation.mutate(mutation.variables);
            },
            onReload,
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
          <CourseFormFields
            form={form}
            initialValues={initialValues}
            disabled={mutation.isPending}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onEditingChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? '保存中' : '保存草稿'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CourseFormFields({
  form,
  initialValues,
  disabled,
}: {
  form: CourseForm;
  initialValues: CourseFormValues;
  disabled: boolean;
}) {
  useEffect(() => {
    form.reset(initialValues);
  }, [form, initialValues]);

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
              value={field.state.value ?? ''}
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
              value={field.state.value ?? ''}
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
                value={field.state.value ?? 'free'}
                items={{ free: '免费', restricted: '受限' }}
                onValueChange={(value) =>
                  field.handleChange(
                    value === 'restricted' ? 'restricted' : 'free'
                  )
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
