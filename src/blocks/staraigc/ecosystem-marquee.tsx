import { usePublicBrands } from '@/lib/staraigc-public-content';

export function StarEcosystemMarquee() {
  const brands = usePublicBrands();
  if (brands.isError || (brands.data && brands.data.length === 0)) return null;

  return (
    <div
      className="group overflow-hidden py-10 sm:py-12"
      aria-label="常用创作工具"
    >
      <div
        className="flex w-max group-hover:[animation-play-state:paused]"
        style={{ animation: 'staraigc-marquee 24s linear infinite' }}
      >
        {[0, 1].map((copyIndex) => (
          <div
            key={copyIndex}
            aria-hidden={copyIndex === 1}
            className="flex shrink-0 items-center gap-12 pr-12 sm:gap-20 sm:pr-20"
          >
            {(brands.data || []).map((brand) => (
              <span
                key={`${copyIndex}-${brand.id}`}
                className="flex h-12 min-w-28 items-center justify-center text-lg font-bold tracking-normal whitespace-nowrap text-white/30 transition-[color,transform] duration-300 hover:scale-110 hover:text-white sm:text-xl"
              >
                {brand.logoImage ? (
                  <img
                    src={brand.logoImage.url}
                    alt={brand.name}
                    className="max-h-10 max-w-32 object-contain"
                    loading="lazy"
                  />
                ) : (
                  brand.name
                )}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
