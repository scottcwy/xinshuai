import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, BookOpen, CircleAlert } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { apiGet } from '@/lib/api-client';
import type { CourseChapter } from '@/lib/learner-academy';
import { PUBLIC_CONTENT_QUERY_OPTIONS } from '@/lib/staraigc-public-content';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { OrbBackground } from '@/components/visuals/orb-background';

import { StarPublicShell } from './public-shell';

interface PublicAcademyCourseDetail {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  coverAssetId: string | null;
  accessPolicy: 'free' | 'restricted';
  chapters: CourseChapter[];
}

export function AcademyCoursePageBlock({ courseId }: { courseId: string }) {
  const courseQuery = useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-academy-course', courseId],
    queryFn: () =>
      apiGet<PublicAcademyCourseDetail>(`/api/public/courses/${courseId}`),
    retry: false,
  });
  const course = courseQuery.data;
  const lessonCount =
    course?.chapters.reduce(
      (total, chapter) => total + chapter.lessons.length,
      0
    ) ?? 0;

  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      eyebrow={course?.category ?? 'AIGC ACADEMY'}
      title={course?.title ?? '课程详情'}
      intro={course?.excerpt ?? '查看已发布的课程目录。'}
    >
      <Link href="/academy" className="staraigc-back">
        <ArrowLeft />
        返回课程目录
      </Link>

      {courseQuery.isPending ? (
        <div className="staraigc-academy-state" role="status">
          <BookOpen aria-hidden="true" />
          <div>
            <h2>正在加载课程</h2>
            <p>请稍候。</p>
          </div>
        </div>
      ) : courseQuery.isError || !course ? (
        <div className="staraigc-academy-state" role="alert">
          <CircleAlert aria-hidden="true" />
          <div>
            <h2>课程不可用</h2>
            <p>课程可能已下架，或暂时无法读取。</p>
          </div>
          <button type="button" onClick={() => courseQuery.refetch()}>
            重试
          </button>
        </div>
      ) : (
        <div className="staraigc-academy-detail">
          <div className="staraigc-detail-lead">
            <MediaFrame
              media={{
                alt: `${course.title}课程封面`,
                kind: 'placeholder',
                width: 1280,
                height: 800,
              }}
            />
            <div className="staraigc-lead-copy">
              <span className="staraigc-accent">{course.category}</span>
              <h2>{course.title}</h2>
              <p>{course.excerpt || '课程介绍待补充'}</p>
              <dl className="staraigc-meta">
                <div>
                  <dt>课程类型</dt>
                  <dd>
                    {course.accessPolicy === 'free' ? '免费课程' : '资格课程'}
                  </dd>
                </div>
                <div>
                  <dt>课程目录</dt>
                  <dd>
                    {course.chapters.length} 章 · {lessonCount} 小节
                  </dd>
                </div>
              </dl>
              <Link href="/learn" className="staraigc-primary">
                进入学习中心
                <ArrowUpRight />
              </Link>
            </div>
          </div>

          <div className="staraigc-course-outline">
            <div>
              <span>COURSE OUTLINE</span>
              <h2>课程目录</h2>
            </div>
            {course.chapters.length === 0 ? (
              <p>课程目录正在准备中。</p>
            ) : (
              course.chapters.map((chapter, chapterIndex) => (
                <section key={chapter.id}>
                  <header>
                    <span>{String(chapterIndex + 1).padStart(2, '0')}</span>
                    <h3>{chapter.title}</h3>
                  </header>
                  <ol>
                    {chapter.lessons.map((lesson) => (
                      <li key={lesson.id}>
                        <BookOpen aria-hidden="true" />
                        <span>{lesson.title}</span>
                        {lesson.isRequired ? <small>必修</small> : null}
                      </li>
                    ))}
                  </ol>
                </section>
              ))
            )}
          </div>
        </div>
      )}
    </StarPublicShell>
  );
}
