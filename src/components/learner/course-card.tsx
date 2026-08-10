import { ArrowRight, BookOpen, Clock3, History } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import type { LearnerCourseSummary } from '@/lib/learner-academy';

export function LearnerCourseCard({
  course,
}: {
  course: LearnerCourseSummary;
}) {
  const historical = course.accessState === 'historical';
  const label = historical
    ? '资格已结束'
    : course.accessPolicy === 'free'
      ? '免费学习'
      : '已获得';
  const action = historical
    ? '查看历史'
    : course.accessPolicy === 'free'
      ? '开始学习'
      : '进入课程';
  const StatusIcon = historical ? History : BookOpen;

  return (
    <article className="learner-page__surface group grid min-w-0 overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:border-[var(--learner-accent)]/55 hover:shadow-[0_18px_42px_rgba(41,52,73,0.12)] md:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="relative flex aspect-[16/9] items-center justify-center overflow-hidden bg-[var(--learner-surface-raised)] md:aspect-auto">
        {course.coverImage ? (
          <img
            src={course.coverImage.url}
            alt={`${course.title}课程封面`}
            className="size-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <>
            <span className="absolute top-5 left-5 text-[10px] font-semibold tracking-[0.16em] text-[var(--learner-muted)]">
              COURSE
            </span>
            <div className="relative grid size-16 place-items-center border border-[var(--learner-border)] bg-[var(--learner-surface)]">
              <BookOpen
                aria-hidden="true"
                className="size-8 text-[var(--learner-accent)]"
              />
            </div>
            <span className="absolute right-5 bottom-5 size-2 rounded-full bg-[var(--learner-accent)]" />
          </>
        )}
      </div>
      <div className="flex min-w-0 flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[var(--learner-accent)]">
            {course.category}
          </span>
          <span className="text-[var(--learner-quiet)]">/</span>
          <span className="inline-flex items-center gap-1.5 text-[var(--learner-muted)]">
            <StatusIcon aria-hidden="true" className="size-3.5" />
            {label}
          </span>
        </div>
        <h2 className="mt-3 text-xl leading-7 font-semibold break-words text-[var(--learner-ink)]">
          {course.title}
        </h2>
        {course.excerpt ? (
          <p className="mt-2 line-clamp-2 text-sm leading-6 break-words text-[var(--learner-body)]">
            {course.excerpt}
          </p>
        ) : (
          <p className="mt-2 flex items-center gap-2 text-sm text-[var(--learner-quiet)]">
            <Clock3 className="size-3.5" />
            课程介绍待补充
          </p>
        )}
        <Link
          href={`/learn/courses/${course.id}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
          className="mt-5 inline-flex min-h-10 items-center gap-2 self-start text-sm font-semibold text-[var(--learner-ink)] hover:text-[var(--learner-accent)]"
        >
          {action}
          <ArrowRight
            aria-hidden="true"
            className="size-4 transition group-hover:translate-x-1"
          />
        </Link>
      </div>
    </article>
  );
}
