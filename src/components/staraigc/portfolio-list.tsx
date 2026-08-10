import { ArrowUpRight } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

import { Link } from '@/core/i18n/navigation';
import type { PublicPortfolioCase } from '@/lib/staraigc-public-content';

import { MediaFrame } from './media-frame';
import { Pagination } from './pagination';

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
        {items.map((item) => (
          <li key={item.id}>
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

      <Pagination
        page={page}
        pageCount={pageCount}
        ariaLabel="案例翻页"
        onPageChange={onPageChange}
      />
    </>
  );
}
