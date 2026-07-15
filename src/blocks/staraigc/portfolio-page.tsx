import { useState } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { PortfolioFilter } from '@/components/staraigc/portfolio-filter';
import {
  filterPortfolio,
  portfolioCategories,
  type getPortfolioCase,
} from '@/content/staraigc/portfolio';
import type { PortfolioCategory } from '@/content/staraigc/types';

import { StarPublicShell } from './public-shell';

export function PortfolioPageBlock() {
  const [category, setCategory] = useState<PortfolioCategory>('全部');
  const items = filterPortfolio(category);
  return (
    <StarPublicShell
      eyebrow="真实业务成果"
      title="案例中心"
      intro="探索我们的 AI 影像创作与商业落地案例"
    >
      <PortfolioFilter
        categories={portfolioCategories}
        value={category}
        onChange={setCategory}
      />
      {items.length ? (
        <div className="staraigc-portfolio-grid">
          {items.map((item, index) => (
            <Link
              href={`/portfolio/${item.id}`}
              key={item.id}
              className={index === 0 ? 'is-wide' : ''}
            >
              <MediaFrame media={item.cover} />
              <span>{item.category}</span>
              <h2>{item.title}</h2>
              <ArrowUpRight />
            </Link>
          ))}
        </div>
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
