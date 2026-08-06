import { useEffect } from 'react';
import { AlertCircle, LockKeyhole, RefreshCw } from 'lucide-react';

import { usePathname, useRouter } from '@/core/i18n/navigation';
import { ApiError } from '@/lib/api-client';
import {
  buildLearnerCallbackUrl,
  buildSignInHref,
} from '@/lib/learner-academy';

export function LearnerQueryError({
  error,
  onRetry,
  compact = false,
}: {
  error: unknown;
  onRetry: () => void;
  compact?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const apiError = error instanceof ApiError ? error : null;

  useEffect(() => {
    if (!apiError?.isUnauthorized) return;
    const callback = buildLearnerCallbackUrl(
      pathname,
      window.location.search,
      window.location.hash
    );
    router.push(buildSignInHref(callback));
  }, [apiError, pathname, router]);

  if (apiError?.isUnauthorized) {
    return <LearnerLoading label="正在前往登录" compact={compact} />;
  }

  const state = getErrorPresentation(apiError);
  const Icon = state.kind === 'access' ? LockKeyhole : AlertCircle;
  return (
    <div
      role="alert"
      className={`learner-page__surface ${compact ? 'p-5' : 'p-7 sm:p-9'}`}
    >
      <Icon
        aria-hidden="true"
        className="size-5 text-[var(--learner-accent)]"
      />
      <h2 className="mt-4 text-lg font-semibold break-words text-[var(--learner-ink)]">
        {state.title}
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 break-words text-[var(--learner-body)]">
        {state.description}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-md border border-[var(--learner-border)] px-4 text-sm font-semibold text-[var(--learner-ink)] hover:bg-[var(--learner-surface-raised)]"
      >
        <RefreshCw aria-hidden="true" className="size-4" />
        重试
      </button>
    </div>
  );
}

function getErrorPresentation(error: ApiError | null) {
  if (error?.code === 'COURSE_ACCESS_REQUIRED' || error?.status === 403) {
    return {
      kind: 'access',
      title: '需要有效的课程访问资格',
      description: '当前资格已结束或尚未获得。历史进度和历史提交仍会保留。',
    } as const;
  }
  if (error?.code === 'NOT_FOUND' || error?.status === 404) {
    return {
      kind: 'missing',
      title: '内容不存在',
      description: '该课程、小节或记录可能已删除。',
    } as const;
  }
  if (error?.code === 'COURSE_NOT_PUBLISHED') {
    return {
      kind: 'conflict',
      title: '课程暂不可学习',
      description: '课程尚未发布，请稍后再试。',
    } as const;
  }
  if (error?.code === 'MEDIA_NOT_READY') {
    return {
      kind: 'conflict',
      title: '视频正在准备',
      description: '媒体还未准备完成，你仍可阅读小节说明。',
    } as const;
  }
  return {
    kind: 'network',
    title: '暂时无法加载',
    description: error?.message || '请检查网络连接后重试。',
  } as const;
}

export function LearnerLoading({
  label,
  compact = false,
}: {
  label: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      className={`learner-page__surface-muted animate-pulse motion-reduce:animate-none ${compact ? 'h-28 p-5' : 'min-h-52 p-8'}`}
    >
      <span className="text-sm text-[var(--learner-muted)]">{label}</span>
      <div className="mt-5 h-3 w-2/3 bg-[var(--learner-border)]" />
      <div className="mt-3 h-3 w-1/2 bg-[var(--learner-border-subtle)]" />
    </div>
  );
}

export function RefreshNotice() {
  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 text-xs text-[var(--learner-muted)]"
    >
      <RefreshCw className="size-3 animate-spin motion-reduce:animate-none" />
      正在刷新
    </span>
  );
}
