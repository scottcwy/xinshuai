import { motion, useReducedMotion } from 'motion/react';

import type { PortfolioCategory } from '@/content/staraigc/types';

export function PortfolioFilter({
  categories,
  value,
  onChange,
}: {
  categories: readonly PortfolioCategory[];
  value: PortfolioCategory;
  onChange: (value: PortfolioCategory) => void;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <div className="staraigc-filter-shell">
      <div className="staraigc-filter" role="tablist" aria-label="案例分类">
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            role="tab"
            aria-selected={value === category}
            onClick={() => onChange(category)}
          >
            {value === category ? (
              <motion.span
                layoutId="portfolio-filter-active"
                className="staraigc-filter-active"
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.36, ease: [0.22, 1, 0.36, 1] }
                }
              />
            ) : null}
            <span className="staraigc-filter-label">{category}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
