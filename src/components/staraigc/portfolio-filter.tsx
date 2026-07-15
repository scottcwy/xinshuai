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
  return (
    <div className="staraigc-filter" role="tablist" aria-label="案例分类">
      {categories.map((category) => (
        <button
          key={category}
          type="button"
          role="tab"
          aria-selected={value === category}
          onClick={() => onChange(category)}
        >
          {category}
        </button>
      ))}
    </div>
  );
}
