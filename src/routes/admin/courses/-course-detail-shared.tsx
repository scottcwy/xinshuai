import type {
  FormAsyncValidateOrFn,
  FormValidateOrFn,
  ReactFormExtendedApi,
} from '@tanstack/react-form';
import type { UseMutationResult } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';

import { ApiError } from '@/lib/api-client';
import {
  AdminConflictState,
  AdminErrorState,
} from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';

/**
 * Form instance shape for this page's useForm calls, which only register an
 * `onSubmit` validator. The remaining validator slots mirror exactly what
 * useForm infers for unprovided validators (the widest allowed union), so
 * instances remain assignable without casts.
 */
export type DashboardForm<
  TFormData,
  TOnSubmit extends undefined | FormValidateOrFn<TFormData> = undefined,
> = ReactFormExtendedApi<
  TFormData,
  FormValidateOrFn<TFormData> | undefined,
  FormValidateOrFn<TFormData> | undefined,
  FormAsyncValidateOrFn<TFormData> | undefined,
  FormValidateOrFn<TFormData> | undefined,
  FormAsyncValidateOrFn<TFormData> | undefined,
  TOnSubmit,
  FormAsyncValidateOrFn<TFormData> | undefined,
  FormValidateOrFn<TFormData> | undefined,
  FormAsyncValidateOrFn<TFormData> | undefined,
  FormAsyncValidateOrFn<TFormData> | undefined,
  unknown
>;

export type DashboardMutation<TVariables> = UseMutationResult<
  unknown,
  Error,
  TVariables,
  unknown
>;

export function mutationError(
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

export function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

export function CheckRow({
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
                : '将在发布时检查')}
        </p>
      </div>
    </div>
  );
}

export function PublishFeedback({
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
