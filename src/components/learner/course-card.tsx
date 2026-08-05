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
    <article className="group grid min-w-0 overflow-hidden border border-white/10 bg-white/[0.035] transition hover:border-white/20 md:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="relative flex aspect-[16/9] items-center justify-center overflow-hidden bg-[#131020] md:aspect-auto">
        <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(99,102,241,.2),transparent_48%,rgba(245,158,11,.1))]" />
        <BookOpen
          aria-hidden="true"
          className="relative size-9 text-white/25"
        />
      </div>
      <div className="flex min-w-0 flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[#a7a9ff]">
            {course.category}
          </span>
          <span className="text-white/25">/</span>
          <span className="inline-flex items-center gap-1.5 text-white/55">
            <StatusIcon aria-hidden="true" className="size-3.5" />
            {label}
          </span>
        </div>
        <h2 className="mt-3 text-xl leading-7 font-semibold break-words text-white">
          {course.title}
        </h2>
        {course.excerpt ? (
          <p className="mt-2 line-clamp-2 text-sm leading-6 break-words text-white/50">
            {course.excerpt}
          </p>
        ) : (
          <p className="mt-2 flex items-center gap-2 text-sm text-white/35">
            <Clock3 className="size-3.5" />
            课程介绍待补充
          </p>
        )}
        <Link
          href={`/learn/courses/${course.id}?courseVersionId=${encodeURIComponent(course.courseVersionId)}`}
          className="mt-5 inline-flex min-h-10 items-center gap-2 self-start text-sm font-semibold text-white hover:text-[#a7a9ff]"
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
