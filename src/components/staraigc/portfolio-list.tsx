import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

import { Link } from '@/core/i18n/navigation';
import type { PublicPortfolioCase } from '@/lib/staraigc-public-content';

import { MediaFrame } from './media-frame';

export function PortfolioList({
  items,
  page,
  pageCount,
  transitionKey,
  onPageChange,
}: {
  items: readonly PublicPortfolioCase[];
  page: number;
  pageCount: number;
  transitionKey: string;
  onPageChange: (page: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1);

  return (
    <>
      <motion.ul
        key={transitionKey}
        className="staraigc-portfolio-grid"
        initial={
          reduceMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 18, filter: 'blur(8px)' }
        }
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{
          duration: reduceMotion ? 0.12 : 0.38,
          ease: [0.22, 1, 0.36, 1],
        }}
        aria-live="polite"
      >
        {items.map((item, index) => (
          <li key={item.id} className={index === 0 ? 'is-wide' : ''}>
            <Link href={`/portfolio/${item.id}`}>
              <MediaFrame
                media={{
                  src: item.coverImage?.url,
                  alt: `${item.title}项目封面`,
                  kind: item.coverImage ? 'image' : 'placeholder',
                  width: 1600,
                  height: 1000,
                }}
              />
              <span>{item.category}</span>
              <h2>{item.title}</h2>
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </li>
        ))}
      </motion.ul>

      <nav className="staraigc-pagination" aria-label="案例翻页">
        <button
          type="button"
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        {pages.map((pageNumber) => (
          <button
            key={pageNumber}
            type="button"
            aria-label={`第 ${pageNumber} 页`}
            aria-current={pageNumber === page ? 'page' : undefined}
            onClick={() => onPageChange(pageNumber)}
          >
            {pageNumber}
          </button>
        ))}
        <button
          type="button"
          aria-label="下一页"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </nav>
    </>
  );
}
