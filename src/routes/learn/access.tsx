import { useEffect, useState } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  Gift,
  ReceiptText,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiGet, type PageResult } from '@/lib/api-client';
import { formatChinaDate, type CourseAccessGrant } from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';
import { useAllLearnerCourses } from '@/hooks/use-learner-courses';
import {
  LearnerLoading,
  LearnerQueryError,
  RefreshNotice,
} from '@/components/learner/query-state';

export const Route = createFileRoute('/learn/access')({
  component: LearnerAccessPage,
});

function LearnerAccessPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);

  // 支付回跳会带 ?success=1 或 ?canceled=1，给一次性反馈后移除参数，
  // 避免刷新重复弹提示。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('success')
      ? 'success'
      : params.get('canceled')
        ? 'canceled'
        : null;
    if (!outcome) return;
    if (outcome === 'success') {
      toast.success('支付成功，资格开通中，稍后刷新即可看到更新。');
      void queryClient.invalidateQueries({
        queryKey: ['learner-access-grants'],
      });
    } else {
      toast.info('支付已取消。如需购买，请回到课程页重新发起。');
    }
    params.delete('success');
    params.delete('canceled');
    const rest = params.toString();
    window.history.replaceState(
      null,
      '',
      rest ? `${window.location.pathname}?${rest}` : window.location.pathname
    );
  }, [queryClient]);

  const grantsQuery = useQuery({
    queryKey: ['learner-access-grants', page],
    queryFn: () =>
      apiGet<PageResult<CourseAccessGrant>>(
        `/api/me/course-access-grants?page=${page}&pageSize=20`
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const coursesQuery = useAllLearnerCourses();
  const courseNames = new Map(
    coursesQuery.data?.items.map((course) => [course.id, course.title]) ?? []
  );

  return (
    <main className="mx-auto w-[min(100%-2rem,1000px)] py-12 sm:py-16">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--learner-border-subtle)] pb-8">
        <div>
          <p className="text-xs font-semibold text-[var(--learner-accent)]">
            账户记录
          </p>
          <h1 className="mt-3 text-3xl font-semibold text-[var(--learner-ink)]">
            课程访问资格
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--learner-body)]">
            此页仅展示本人资格流水。资格延长、撤销和订单确认由管理员处理。
          </p>
        </div>
        {grantsQuery.isFetching && grantsQuery.data ? <RefreshNotice /> : null}
      </header>

      {grantsQuery.isPending ? (
        <div className="mt-7">
          <LearnerLoading label="正在加载资格记录" />
        </div>
      ) : null}
      {grantsQuery.isError ? (
        <div className="mt-7">
          <LearnerQueryError
            error={grantsQuery.error}
            onRetry={() => grantsQuery.refetch()}
          />
        </div>
      ) : null}
      {grantsQuery.data?.items.length === 0 ? (
        <p className="mt-8 border border-dashed border-[var(--learner-border)] bg-[var(--learner-surface-muted)] p-8 text-center text-sm text-[var(--learner-muted)]">
          暂无课程访问资格记录。免费课程不会产生资格流水。
        </p>
      ) : null}
      <div className="mt-7 space-y-3">
        {grantsQuery.data?.items.map((grant) => {
          const status = grantStatus(grant);
          const StatusIcon =
            status.kind === 'active'
              ? CircleCheck
              : status.kind === 'revoked'
                ? CircleX
                : CalendarClock;
          const SourceIcon = grant.sourceType === 'order' ? ReceiptText : Gift;
          return (
            <article
              key={grant.id}
              className="learner-page__surface grid min-w-0 gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto]"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[var(--learner-link)]">
                    <SourceIcon className="size-3.5" />
                    {grant.sourceType === 'order'
                      ? '课程订单'
                      : grant.sourceType === 'manual'
                        ? '人工赠送'
                        : '延期补偿'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 ${status.kind === 'active' ? 'text-[var(--learner-success)]' : status.kind === 'revoked' ? 'text-[var(--learner-danger)]' : 'text-[var(--learner-accent)]'}`}
                  >
                    <StatusIcon className="size-3.5" />
                    {status.label}
                  </span>
                </div>
                <h2 className="mt-3 text-lg font-semibold break-words text-[var(--learner-ink)]">
                  {courseNames.get(grant.courseId) ||
                    m['learner.access.course_unavailable']()}
                </h2>
                {!courseNames.has(grant.courseId) ? (
                  <p className="mt-1 text-xs break-all text-[var(--learner-quiet)]">
                    {m['learner.access.course_id']()}：…
                    {grant.courseId.slice(-8)}
                  </p>
                ) : null}
                {grant.reason ? (
                  <p className="mt-3 text-sm leading-6 break-words text-[var(--learner-body)]">
                    原因：{grant.reason}
                  </p>
                ) : null}
                {grant.revokedAt && grant.revokeReason ? (
                  <p className="mt-2 text-sm leading-6 break-words text-[#ffabb6]/75">
                    撤销原因：{grant.revokeReason}
                  </p>
                ) : null}
              </div>
              <dl className="grid content-start gap-3 text-xs sm:min-w-56">
                <div>
                  <dt className="text-[var(--learner-quiet)]">生效时间</dt>
                  <dd className="mt-1 text-[var(--learner-body)]">
                    {formatChinaDate(grant.startsAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--learner-quiet)]">到期时间</dt>
                  <dd className="mt-1 text-[var(--learner-body)]">
                    {formatChinaDate(grant.expiresAt)}
                  </dd>
                </div>
                {grant.revokedAt ? (
                  <div>
                    <dt className="text-[var(--learner-quiet)]">撤销时间</dt>
                    <dd className="mt-1 text-[var(--learner-body)]">
                      {formatChinaDate(grant.revokedAt)}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </article>
          );
        })}
      </div>
      {(grantsQuery.data?.total ?? 0) > 20 ? (
        <nav aria-label="资格记录分页" className="mt-6 flex items-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="min-h-10 border border-[var(--learner-border)] px-4 text-sm hover:bg-[var(--learner-surface-raised)] disabled:opacity-30"
          >
            上一页
          </button>
          <span className="text-xs text-[var(--learner-muted)]">
            第 {page} 页
          </span>
          <button
            type="button"
            disabled={page * 20 >= (grantsQuery.data?.total ?? 0)}
            onClick={() => setPage((value) => value + 1)}
            className="min-h-10 border border-[var(--learner-border)] px-4 text-sm hover:bg-[var(--learner-surface-raised)] disabled:opacity-30"
          >
            下一页
          </button>
        </nav>
      ) : null}
    </main>
  );
}

function grantStatus(grant: CourseAccessGrant) {
  if (grant.revokedAt) return { kind: 'revoked', label: '已撤销' } as const;
  const now = Date.now();
  const starts = new Date(grant.startsAt).getTime();
  const expires = new Date(grant.expiresAt).getTime();
  if (starts <= now && now < expires)
    return { kind: 'active', label: '当前有效' } as const;
  if (now < starts) return { kind: 'pending', label: '待生效' } as const;
  return { kind: 'expired', label: '已过期' } as const;
}
