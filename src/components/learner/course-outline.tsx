import { Check, Circle, FileCheck2, Play, Timer } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import type { CourseChapter, LessonWithProgress } from '@/lib/learner-academy';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

export function CourseOutline({
  courseId,
  chapters,
  lessons,
  currentLessonId,
  historical = false,
  onNavigate,
}: {
  courseId: string;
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
        {sortedChapters.map((chapter, chapterIndex) => (
          <AccordionItem
            key={chapter.id}
            value={chapter.id}
            className="border-white/8"
          >
            <AccordionTrigger className="min-h-14 px-3 text-white hover:no-underline">
              <span className="min-w-0 pr-3 text-left">
                <span className="block text-[11px] font-semibold text-white/35">
                  章节 {String(chapterIndex + 1).padStart(2, '0')}
                </span>
                <span className="mt-1 block text-sm leading-5 break-words">
                  {chapter.title}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="pb-3">
              <ol className="space-y-1">
                {[...chapter.lessons]
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((lesson, lessonIndex) => {
                    const progress = progressById.get(lesson.id);
                    const current = lesson.id === currentLessonId;
                    const content = (
                      <>
                        <span
                          className="mt-0.5 flex size-6 shrink-0 items-center justify-center"
                          aria-hidden="true"
                        >
                          {progress?.state === 'completed' ? (
                            <Check className="size-4 text-[#58cba4]" />
                          ) : current ? (
                            <Play className="size-4 fill-current text-[#f59e0b]" />
                          ) : (
                            <Circle className="size-3.5 text-white/30" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm leading-5 break-words">
                            {lessonIndex + 1}. {lesson.title}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-white/38">
                            {lesson.isRequired ? (
                              <span>必修</span>
                            ) : (
                              <span>选修</span>
                            )}
                            {lesson.assignmentIds.length ? (
                              <span className="inline-flex items-center gap-1">
                                <FileCheck2 className="size-3" />
                                作业
                              </span>
                            ) : null}
                            {progress?.state === 'in-progress' ? (
                              <span className="inline-flex items-center gap-1">
                                <Timer className="size-3" />
                                {formatPosition(progress.positionSeconds)}
                              </span>
                            ) : null}
                            {progress?.state === 'completed' ? (
                              <span>已完成</span>
                            ) : null}
                          </span>
                        </span>
                      </>
                    );

                    if (historical) {
                      return (
                        <li
                          key={lesson.id}
                          className="flex min-w-0 gap-2 px-3 py-2.5 text-white/62"
                        >
                          {content}
                        </li>
                      );
                    }
                    return (
                      <li key={lesson.id}>
                        <Link
                          href={`/learn/courses/${courseId}/lessons/${lesson.id}`}
                          aria-current={current ? 'page' : undefined}
                          className="flex min-w-0 gap-2 px-3 py-2.5 text-white/62 transition hover:bg-white/5 hover:text-white aria-[current=page]:bg-[#f59e0b]/10 aria-[current=page]:text-white"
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
        ))}
      </Accordion>
    </nav>
  );
}

function formatPosition(seconds: number) {
  const value = Math.max(0, Math.trunc(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}
