import { z } from 'zod';

import { ApiError } from '@/lib/api-client';
import type { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminConflictState,
  AdminErrorState,
} from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';

import type { AdminSubmission } from './-course-types';
import type { DashboardForm } from './courses/-course-detail-shared';

export const PAGE_SIZE = 20;
export const ASSIGNMENT_PAGE_SIZE = 100;

// Grading queue filters mirror the derived-status contract of
// GET /api/admin/assignments/:assignmentId/submissions?status=…
export const STATUS_FILTERS = [
  { value: 'all', label: '全部提交' },
  { value: 'pending', label: '待批改' },
  { value: 'reviewed', label: '已批改' },
  { value: 'superseded', label: '已过期尝试' },
  { value: 'late', label: '迟交' },
] as const;

export type StatusFilter = (typeof STATUS_FILTERS)[number]['value'];

export const reviewSchema = z.object({
  grade: z
    .string()
    .trim()
    .regex(/^\d+$/, '评分必须是 0 到 100 的整数')
    .refine((value) => Number(value) >= 0 && Number(value) <= 100, {
      message: '评分必须是 0 到 100 的整数',
    }),
});

export type ReviewFormValues = z.infer<typeof reviewSchema>;

export const EMPTY_REVIEW_FORM: ReviewFormValues = {
  grade: '',
};

export type GradingReviewForm = DashboardForm<
  ReviewFormValues,
  typeof reviewSchema
>;

export type GradingPermissionsQuery = ReturnType<typeof useUserPermissions>;

// ── Helpers ──────────────────────────────────────────────────────

export function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

export function gradeLabel(grade: number | null) {
  if (grade == null) return '未评分';
  return `${grade} 分`;
}

export function gradeVariant(grade: number | null) {
  if (grade == null) return 'outline' as const;
  if (grade >= 80) return 'default' as const;
  if (grade >= 60) return 'secondary' as const;
  return 'destructive' as const;
}

export function statusBadge(status: AdminSubmission['status']) {
  if (status === 'pending') return <Badge variant="secondary">待批改</Badge>;
  if (status === 'reviewed') return <Badge>已批改</Badge>;
  if (status === 'superseded')
    return <Badge variant="outline">已过期尝试</Badge>;
  return null;
}

// ── Mutation feedback ────────────────────────────────────────────

export function MutationFeedback({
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
