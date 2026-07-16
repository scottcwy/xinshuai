import { useState } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { PortfolioFilter } from '@/components/staraigc/portfolio-filter';
import { PortfolioIntro } from '@/components/staraigc/portfolio-intro';
import { PortfolioList } from '@/components/staraigc/portfolio-list';
import { OrbBackground } from '@/components/visuals/orb-background';
import {
  filterPortfolio,
  paginatePortfolio,
  portfolioCategories,
  type getPortfolioCase,
} from '@/content/staraigc/portfolio';
import type { PortfolioCategory } from '@/content/staraigc/types';

import { StarPublicShell } from './public-shell';

export function PortfolioPageBlock() {
  const [category, setCategory] = useState<PortfolioCategory>('全部');
  const [requestedPage, setRequestedPage] = useState(1);
  const filteredItems = filterPortfolio(category);
  const { items, page, pageCount } = paginatePortfolio(
    filteredItems,
    requestedPage
  );

  const changeCategory = (nextCategory: PortfolioCategory) => {
    setCategory(nextCategory);
    setRequestedPage(1);
  };

  return (
    <StarPublicShell
      background={
        <OrbBackground
          position="fixed"
          className="mee-about-orb"
          speed={0.42}
          rotationSpeed={0.32}
          starCount={125}
          starSpeed={0.35}
        />
      }
      lead={<PortfolioIntro />}
      contentId="portfolio-cases"
      eyebrow="真实业务成果"
      title="案例中心"
      intro="探索我们的 AI 影像创作与商业落地案例"
    >
      <PortfolioFilter
        categories={portfolioCategories}
        value={category}
        onChange={changeCategory}
      />
      {items.length ? (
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
    </StarPublicShell>
  );
}
type Case = NonNullable<ReturnType<typeof getPortfolioCase>>;
export function PortfolioDetailBlock({ item }: { item: Case }) {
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
      <MediaFrame media={item.cover} className="staraigc-detail-cover" />
      <dl className="staraigc-meta">
        {[
          ['客户', item.client],
          ['服务类型', item.category],
          ['完成时间', item.completedAt],
          ['负责人', item.lead],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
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
