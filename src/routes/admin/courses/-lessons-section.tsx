import { useEffect } from 'react';
import { z } from 'zod';

import { TextField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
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

import type { AdminChapter, AdminCourseAssignment } from '../-course-types';
import { MediaAssetPicker } from '../-media-asset-picker';
import type { DashboardForm, DashboardMutation } from './-course-detail-shared';

export const lessonSchema = z.object({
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

export type LessonFormValues = z.infer<typeof lessonSchema>;

export const emptyLessonForm: LessonFormValues = {
  title: '',
  description: '',
  videoAssetId: '',
  assignmentId: '',
  isRequired: true,
  sortOrder: '0',
};

export type LessonPayload = {
  chapterId: string;
  title: string;
  description: string;
  videoAssetId: string | null;
  assignmentId: string | null;
  isRequired: boolean;
  sortOrder: number;
};

export function lessonPayload(value: LessonFormValues) {
  return {
    title: value.title.trim(),
    description: value.description.trim(),
    videoAssetId: value.videoAssetId.trim() || null,
    assignmentId: value.assignmentId || null,
    isRequired: value.isRequired,
    sortOrder: Number(value.sortOrder),
  };
}

export type LessonForm = DashboardForm<LessonFormValues, typeof lessonSchema>;

export function LessonCreateDialog({
  lessonChapter,
  onDismiss,
  form,
  mutation,
  assignments,
  initialValues,
}: {
  lessonChapter: AdminChapter | null;
  onDismiss: () => void;
  form: LessonForm;
  mutation: DashboardMutation<LessonPayload>;
  assignments: AdminCourseAssignment[];
  initialValues: LessonFormValues;
}) {
  return (
    <Dialog
      open={Boolean(lessonChapter)}
      onOpenChange={(open) => {
        if (!mutation.isPending && !open) onDismiss();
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
            void form.handleSubmit();
          }}
        >
          <LessonFormFields
            form={form}
            initialValues={initialValues}
            assignments={assignments}
            disabled={mutation.isPending}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDismiss}>
              取消
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? '保存中' : '保存小节'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LessonFormFields({
  form,
  initialValues,
  assignments,
  disabled,
}: {
  form: LessonForm;
  initialValues: LessonFormValues;
  assignments: AdminCourseAssignment[];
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
              value={field.state.value ?? ''}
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
              可留空；只能选择已处理完成的视频。
            </p>
          </div>
        )}
      </form.Field>
      <form.Field name="assignmentId">
        {(field) => (
          <div className="flex flex-col gap-2">
            <Label htmlFor={field.name}>引用作业</Label>
            <Select
              value={field.state.value ?? 'none'}
              onValueChange={(value) =>
                field.handleChange(
                  value == null || value === 'none' ? '' : value
                )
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
