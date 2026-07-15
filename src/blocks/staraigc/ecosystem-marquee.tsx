import { ecosystemTools } from './content';

export function StarEcosystemMarquee() {
  return (
    <div
      className="group overflow-hidden border-y border-white/10 py-10 sm:py-12"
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
            {ecosystemTools.map((tool) => (
              <span
                key={`${copyIndex}-${tool}`}
                className="text-lg font-bold tracking-normal whitespace-nowrap text-white/30 transition-[color,transform] duration-300 hover:scale-110 hover:text-white sm:text-xl"
              >
                {tool}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
