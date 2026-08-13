import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookOpen,
  CircleAlert,
  LoaderCircle,
} from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { apiGet, type PageResult } from '@/lib/api-client';
import { PUBLIC_CONTENT_QUERY_OPTIONS } from '@/lib/staraigc-public-content';
import { useStableHeight } from '@/hooks/use-stable-height';
import { CloudHero } from '@/components/staraigc/cloud-hero';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { Pagination } from '@/components/staraigc/pagination';
import { OrbBackground } from '@/components/visuals/orb-background';

import { AiNewsBoard } from './ai-news-board';
import { StarPublicShell } from './public-shell';

export interface PublicAcademyCourse {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  coverImage: { id: string; url: string } | null;
  accessPolicy: 'free' | 'restricted';
}

const ACADEMY_PAGE_SIZE = 6;

function AcademyCatalogState({
  kind,
  onRetry,
}: {
  kind: 'loading' | 'error' | 'empty';
  onRetry?: () => void;
}) {
  const content = {
    loading: {
      icon: <LoaderCircle className="animate-spin" aria-hidden="true" />,
      title: '正在加载课程',
      description: '请稍候。',
    },
    error: {
      icon: <CircleAlert aria-hidden="true" />,
      title: '课程加载失败',
      description: '暂时无法获取已发布课程。',
    },
    empty: {
      icon: <BookOpen aria-hidden="true" />,
      title: '课程正在准备中',
      description: '新课程发布后会在这里显示。',
    },
  }[kind];

  return (
    <div className="staraigc-academy-state" role="status">
      {content.icon}
      <div>
        <h2>{content.title}</h2>
        <p>{content.description}</p>
      </div>
      {kind === 'error' && onRetry ? (
        <button type="button" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}

export function AcademyPageBlock() {
  const stable = useStableHeight();
  const [page, setPage] = useState(1);
  const coursesQuery = useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-academy-courses', page],
    queryFn: () =>
      apiGet<PageResult<PublicAcademyCourse>>(
        `/api/public/courses?page=${page}&pageSize=${ACADEMY_PAGE_SIZE}`
      ),
    retry: false,
  });
  const pageCount = Math.max(
    1,
    Math.ceil((coursesQuery.data?.total ?? 0) / ACADEMY_PAGE_SIZE)
  );

  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      lead={
        <CloudHero
          variant="ocean"
          dataSection="academy-hero"
          titleId="academy-hero-title"
          eyebrow="项目实战 · 系统进阶"
          title="把 AI 工具"
          accent="练成创作能力。"
          description={
            <>
              不追逐零散技巧，用真实项目把提示、工作流与人的判断组织成
              <strong>可复用的方法</strong>。
            </>
          }
          actionHref="#academy-courses"
          actionLabel="探索学院课程"
          scrollLabel="SCROLL TO LEARN"
        />
      }
      contentId="academy-courses"
      eyebrow="LEARNING PATH"
      title="AIGC学院"
      intro="从单点工具到完整作品，用可跟做、可交付的项目路径建立稳定能力。"
    >
      <AiNewsBoard />

      <div className="staraigc-academy-intro">
        <p>从一条指令到一支完整短片，用项目把工具连接成方法。</p>
        <Link href="/learn" className="staraigc-primary">
          进入学习中心
          <ArrowUpRight />
        </Link>
      </div>

      <div ref={stable.ref} style={stable.style}>
        {coursesQuery.isPending ? (
          <div
            className="staraigc-course-list"
            role="status"
            aria-label="正在加载课程"
          >
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <article key={index}>
                <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-xs" />
                <div className="staraigc-skeleton staraigc-skeleton-media" />
                <div className="staraigc-skeleton-body">
                  <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-sm" />
                  <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-md" />
                  <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-sm" />
                </div>
              </article>
            ))}
            <div className="staraigc-skeleton-pagination" aria-hidden="true" />
          </div>
        ) : coursesQuery.isError ? (
          <AcademyCatalogState
            kind="error"
            onRetry={() => coursesQuery.refetch()}
          />
        ) : coursesQuery.data.items.length === 0 ? (
          <AcademyCatalogState kind="empty" />
        ) : (
          <>
            <div className="staraigc-course-list">
              {coursesQuery.data.items.map((course, index) => (
                <article key={course.id}>
                  <div className="staraigc-course-index">
                    {String(
                      (page - 1) * ACADEMY_PAGE_SIZE + index + 1
                    ).padStart(2, '0')}
                  </div>
                  <MediaFrame
                    media={{
                      alt: `${course.title}课程封面`,
                      src: course.coverImage?.url,
                      kind: course.coverImage ? 'image' : 'placeholder',
                      width: 1280,
                      height: 800,
                    }}
                  />
                  <div>
                    <span>{course.category}</span>
                    <Link href={`/learn/courses/${course.id}`}>
                      <h2>{course.title}</h2>
                    </Link>
                    <p>{course.excerpt || '课程介绍待补充'}</p>
                    <Link
                      href={`/learn/courses/${course.id}`}
                      className="staraigc-text-link"
                    >
                      查看课程
                      <ArrowUpRight />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
            <Pagination
              page={page}
              pageCount={pageCount}
              ariaLabel="课程翻页"
              onPageChange={setPage}
            />
          </>
        )}
      </div>
    </StarPublicShell>
  );
}
