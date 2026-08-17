import { useState } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import {
  usePublicPortfolio,
  usePublicPortfolioDetail,
} from '@/lib/staraigc-public-content';
import { useStableHeight } from '@/hooks/use-stable-height';
import { CloudHero } from '@/components/staraigc/cloud-hero';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { PortfolioFilter } from '@/components/staraigc/portfolio-filter';
import { PortfolioList } from '@/components/staraigc/portfolio-list';
import { PortfolioVideo } from '@/components/staraigc/portfolio-video';
import { OrbBackground } from '@/components/visuals/orb-background';

import { StarPublicShell } from './public-shell';

const PORTFOLIO_PAGE_SIZE = 3;

export function PortfolioPageBlock() {
  const stable = useStableHeight();
  const portfolio = usePublicPortfolio();
  const [category, setCategory] = useState('全部');
  const [requestedPage, setRequestedPage] = useState(1);
  const categories = [
    '全部',
    ...new Set((portfolio.data || []).map((item) => item.category)),
  ];
  const filteredItems =
    category === '全部'
      ? portfolio.data || []
      : (portfolio.data || []).filter((item) => item.category === category);
  const pageCount = Math.ceil(filteredItems.length / PORTFOLIO_PAGE_SIZE);
  const page = pageCount ? Math.min(requestedPage, pageCount) : 1;
  const items = filteredItems.slice(
    (page - 1) * PORTFOLIO_PAGE_SIZE,
    page * PORTFOLIO_PAGE_SIZE
  );

  const changeCategory = (nextCategory: string) => {
    setCategory(nextCategory);
    setRequestedPage(1);
  };

  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      lead={
        <CloudHero
          variant="stars"
          dataSection="tv-hero"
          titleId="tv-hero-title"
          eyebrow="AIGC 影像 · 商业表达"
          title="把想象力"
          accent="变成可交付的影像。"
          description={
            <>
              从策略、脚本、分镜到生成与后期，我们把创意判断与机器效率组织成真正服务
              <strong>品牌价值</strong>的影像作品。
            </>
          }
          actionHref="#portfolio-cases"
          actionLabel="浏览精选案例"
          scrollLabel="SCROLL TO WATCH"
        />
      }
      contentId="portfolio-cases"
      eyebrow="SELECTED WORKS"
      title="浮光TV 精选案例"
      intro="从概念到成片，看见 AI 影像如何进入真实的品牌与商业现场。"
    >
      <PortfolioFilter
        categories={categories}
        value={category}
        onChange={changeCategory}
      />
      <div ref={stable.ref} style={stable.style}>
        {portfolio.isPending ? (
          <>
            <ul
              className="staraigc-portfolio-grid"
              role="status"
              aria-label="正在加载公开案例"
            >
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <li key={index}>
                  <div className="staraigc-skeleton staraigc-skeleton-media" />
                  <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-sm" />
                  <span className="staraigc-skeleton staraigc-skeleton-line staraigc-skeleton-line-lg" />
                </li>
              ))}
            </ul>
            <div className="staraigc-skeleton-pagination" aria-hidden="true" />
          </>
        ) : portfolio.isError ? (
          <div className="staraigc-empty" role="alert">
            <h2>案例暂时无法加载</h2>
            <p>请稍后刷新页面重试。</p>
          </div>
        ) : items.length ? (
          <PortfolioList
            items={items}
            page={page}
            pageCount={pageCount}
            transitionKey={`${category}-${page}`}
            onPageChange={setRequestedPage}
          />
        ) : (
          <div className="staraigc-empty">
            <h2>这个分类还没有公开案例</h2>
            <p>AIGC 培训案例正在整理中，你可以先查看课程或联系我们。</p>
            <Link href="/contact">咨询培训方案</Link>
          </div>
        )}
      </div>
    </StarPublicShell>
  );
}

export function PublicPortfolioDetailPage({ caseId }: { caseId: string }) {
  const portfolio = usePublicPortfolioDetail(caseId);

  if (portfolio.isPending) {
    return <PortfolioDetailState title="正在加载案例" />;
  }
  if (portfolio.isError) {
    return (
      <PortfolioDetailState
        title="案例不存在或暂时无法加载"
        detail="请返回案例列表重新选择。"
      />
    );
  }

  return <PortfolioDetailBlock item={portfolio.data} />;
}

function PortfolioDetailState({
  title,
  detail,
}: {
  title: string;
  detail?: string;
}) {
  return (
    <StarPublicShell eyebrow="SELECTED WORK" title={title} intro={detail || ''}>
      <Link href="/portfolio" className="staraigc-back">
        <ArrowLeft />
        返回案例列表
      </Link>
    </StarPublicShell>
  );
}

function PortfolioDetailBlock({
  item,
}: {
  item: NonNullable<ReturnType<typeof usePublicPortfolioDetail>['data']>;
}) {
  return (
    <StarPublicShell
      eyebrow={item.classification}
      title={item.title}
      intro="从业务问题到可交付成果，查看项目的关键路径。"
    >
      <Link href="/portfolio" className="staraigc-back">
        <ArrowLeft />
        返回案例列表
      </Link>
      {item.hasVideo ? (
        <PortfolioVideo caseId={item.id} />
      ) : (
        <MediaFrame
          media={{
            src: item.coverImage?.url,
            alt: `${item.title}项目封面`,
            kind: item.coverImage ? 'image' : 'placeholder',
            width: 1600,
            height: 1000,
          }}
          className="staraigc-detail-cover"
        />
      )}
      <dl className="staraigc-meta">
        {[
          ['客户', item.client],
          ['服务类型', item.category],
          ['完成时间', item.completedMonth],
          ['负责人', item.lead],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
      {item.overview ? (
        <section className="staraigc-subsection staraigc-prose">
          <h2>项目概述</h2>
          <p>{item.overview}</p>
        </section>
      ) : null}
      {item.sections?.map((section) => (
        <section
          className="staraigc-subsection staraigc-prose"
          key={section.title}
        >
          <h2>{section.title}</h2>
          {section.body ? <p>{section.body}</p> : null}
          {section.items ? (
            <ul>
              {section.items.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      <Link href="/contact" className="staraigc-primary">
        联系合作
        <ArrowUpRight />
      </Link>
    </StarPublicShell>
  );
}
