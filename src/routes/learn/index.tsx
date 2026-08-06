import { useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import {
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { m } from '@/paraglide/messages.js';
import { useLearnerCourses } from '@/hooks/use-learner-courses';
import { LearnerCourseCard } from '@/components/learner/course-card';
import {
  LearnerLoading,
  LearnerQueryError,
  RefreshNotice,
} from '@/components/learner/query-state';

export const Route = createFileRoute('/learn/')({
  head: () => ({ meta: [{ title: '我的学习｜浮光AIGC' }] }),
  component: LearnerHomePage,
});

function LearnerHomePage() {
  const [page, setPage] = useState(1);
  const coursesQuery = useLearnerCourses(page, 12);
  const pageCount = Math.max(
    1,
    Math.ceil((coursesQuery.data?.total ?? 0) / 12)
  );

  return (
    <main className="mx-auto w-[min(100%-2rem,1120px)] py-12 sm:py-16">
      <header className="flex flex-col gap-5 border-b border-[var(--learner-border-subtle)] pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--learner-accent)]">
            {m['learner.home.eyebrow']()}
          </p>
          <h1 className="mt-3 text-3xl font-semibold break-words text-[var(--learner-ink)] sm:text-4xl">
            {m['learner.home.title']()}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--learner-body)]">
            {m['learner.home.description']()}
          </p>
        </div>
        {coursesQuery.isFetching && coursesQuery.data ? (
          <RefreshNotice />
        ) : null}
      </header>

      {coursesQuery.isPending ? (
        <div className="mt-7 grid gap-4">
          <LearnerLoading label={m['learner.home.loading']()} />
          <LearnerLoading label={m['learner.home.loading']()} />
        </div>
      ) : null}
      {coursesQuery.isError ? (
        <div className="mt-7">
          <LearnerQueryError
            error={coursesQuery.error}
            onRetry={() => coursesQuery.refetch()}
          />
        </div>
      ) : null}
      {coursesQuery.data?.items.length === 0 ? (
        <section
          className="mt-8 border border-dashed border-[var(--learner-border)] bg-[var(--learner-surface-muted)] px-5 py-12 text-center"
          aria-labelledby="empty-courses-title"
        >
          <BookOpen className="mx-auto size-7 text-[var(--learner-muted)]" />
          <h2
            id="empty-courses-title"
            className="mt-4 text-lg font-semibold text-[var(--learner-ink)]"
          >
            {m['learner.home.empty_title']()}
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--learner-body)]">
            {m['learner.home.empty_description']()}
          </p>
          <Link
            href="/academy"
            className="mt-5 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[var(--learner-link)] hover:text-[var(--learner-accent)]"
          >
            {m['learner.home.public_academy']()}
            <ArrowUpRight className="size-4" />
          </Link>
        </section>
      ) : null}
      {coursesQuery.data?.items.length ? (
        <section aria-label="课程列表" className="mt-8 grid gap-4">
          {coursesQuery.data.items.map((course) => (
            <LearnerCourseCard key={course.id} course={course} />
          ))}
        </section>
      ) : null}

      {pageCount > 1 ? (
        <nav
          aria-label="课程列表分页"
          className="mt-8 flex items-center justify-center gap-3"
        >
          <button
            type="button"
            aria-label="上一页"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="grid size-10 place-items-center border border-[var(--learner-border)] text-[var(--learner-ink)] transition hover:bg-[var(--learner-surface-raised)] disabled:opacity-30"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-sm text-[var(--learner-muted)]">
            {page} / {pageCount}
          </span>
          <button
            type="button"
            aria-label="下一页"
            disabled={page >= pageCount}
            onClick={() => setPage((value) => value + 1)}
            className="grid size-10 place-items-center border border-[var(--learner-border)] text-[var(--learner-ink)] transition hover:bg-[var(--learner-surface-raised)] disabled:opacity-30"
          >
            <ChevronRight className="size-4" />
          </button>
        </nav>
      ) : null}
    </main>
  );
}
