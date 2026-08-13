import { Check, Circle, FileCheck2, Lock, Play, Timer } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import {
  formatUnlockHint,
  isChapterLocked,
  type CourseChapter,
  type LessonWithProgress,
} from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

export function CourseOutline({
  courseId,
  courseVersionId,
  chapters,
  lessons,
  currentLessonId,
  historical = false,
  onNavigate,
}: {
  courseId: string;
  courseVersionId?: string;
  chapters: CourseChapter[];
  lessons: LessonWithProgress[];
  currentLessonId?: string;
  historical?: boolean;
  onNavigate?: () => void;
}) {
  const progressById = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const sortedChapters = [...chapters].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const currentChapter = lessons.find(
    (lesson) => lesson.id === currentLessonId
  )?.chapterId;

  return (
    <nav aria-label="课程目录" className="min-w-0">
      <Accordion
        defaultValue={
          currentChapter
            ? [currentChapter]
            : sortedChapters[0]
              ? [sortedChapters[0].id]
              : []
        }
      >
        {sortedChapters.map((chapter, chapterIndex) => {
          const locked = isChapterLocked(chapter.unlockState);
          return (
            <AccordionItem
              key={chapter.id}
              value={chapter.id}
              className="border-[var(--learner-border-subtle)]"
            >
              <AccordionTrigger className="min-h-14 px-3 text-[var(--learner-ink)] hover:bg-[var(--learner-surface-raised)] hover:no-underline">
                <span className="min-w-0 pr-3 text-left">
                  <span className="block text-[11px] font-semibold text-[var(--learner-muted)]">
                    章节 {String(chapterIndex + 1).padStart(2, '0')}
                  </span>
                  <span className="mt-1 block text-sm leading-5 break-words">
                    {chapter.title}
                  </span>
                </span>
                {locked ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 border border-[var(--learner-warning-border)] bg-[var(--learner-warning-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--learner-accent)]">
                    <Lock aria-hidden="true" className="size-3" />第{' '}
                    {chapter.unlockDay} 天 · 尚未解锁
                  </span>
                ) : null}
              </AccordionTrigger>
              <AccordionContent className="pb-3">
                <ol className="space-y-1">
                  {[...chapter.lessons]
                    .sort(
                      (a, b) =>
                        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
                        a.id.localeCompare(b.id)
                    )
                    .map((lesson, lessonIndex) => {
                      const progress = progressById.get(lesson.id);
                      const current = lesson.id === currentLessonId;
                      const content = (
                        <>
                          <span
                            className="mt-0.5 flex size-6 shrink-0 items-center justify-center"
                            aria-hidden="true"
                          >
                            {locked ? (
                              <Lock className="size-3.5 text-[var(--learner-quiet)]" />
                            ) : progress?.state === 'completed' ? (
                              <Check className="size-4 text-[var(--learner-success)]" />
                            ) : current ? (
                              <Play className="size-4 fill-current text-[var(--learner-accent)]" />
                            ) : (
                              <Circle className="size-3.5 text-[var(--learner-quiet)]" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm leading-5 break-words">
                              {lessonIndex + 1}. {lesson.title}
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--learner-muted)]">
                              {locked ? (
                                <span>{formatUnlockHint(chapter)}</span>
                              ) : (
                                <>
                                  {lesson.isRequired ? (
                                    <span>必修</span>
                                  ) : (
                                    <span>选修</span>
                                  )}
                                  {(lesson.assignmentIds ?? []).length ? (
                                    <span className="inline-flex items-center gap-1">
                                      <FileCheck2 className="size-3" />
                                      作业
                                    </span>
                                  ) : null}
                                  {progress?.state === 'in-progress' ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Timer className="size-3" />
                                      {m['learner.course.watched']()}{' '}
                                      {formatPosition(progress.positionSeconds)}
                                    </span>
                                  ) : null}
                                  {progress?.state === 'completed' ? (
                                    <span>已完成</span>
                                  ) : null}
                                </>
                              )}
                            </span>
                          </span>
                        </>
                      );

                      if (historical || locked) {
                        return (
                          <li
                            key={lesson.id}
                            className="flex min-w-0 gap-2 px-3 py-2.5 text-[var(--learner-body)]"
                          >
                            {content}
                          </li>
                        );
                      }
                      return (
                        <li key={lesson.id}>
                          <Link
                            href={`/learn/courses/${courseId}/lessons/${lesson.id}${courseVersionId ? `?courseVersionId=${encodeURIComponent(courseVersionId)}` : ''}`}
                            aria-current={current ? 'page' : undefined}
                            className="flex min-w-0 gap-2 px-3 py-2.5 text-[var(--learner-body)] transition hover:bg-[var(--learner-state)] hover:text-[var(--learner-ink)] aria-[current=page]:bg-[var(--learner-nav-active)] aria-[current=page]:text-[var(--learner-ink)]"
                            onClick={onNavigate}
                          >
                            {content}
                          </Link>
                        </li>
                      );
                    })}
                </ol>
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
    </nav>
  );
}

function formatPosition(seconds: number) {
  const value = Math.max(0, Math.trunc(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}
