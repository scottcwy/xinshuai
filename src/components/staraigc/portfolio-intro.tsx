import { ArrowDown, ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';

export function PortfolioIntro() {
  return (
    <section
      className="staraigc-portfolio-intro"
      aria-labelledby="portfolio-intro-title"
    >
      <div className="staraigc-portfolio-intro__content">
        <div className="staraigc-portfolio-intro__copy">
          <h1
            id="portfolio-intro-title"
            className="staraigc-portfolio-intro__title-reveal"
          >
            <span>重新定义</span>
            <span className="staraigc-portfolio-intro__outline">数字</span>
            <span className="staraigc-portfolio-intro__accent">高度。</span>
          </h1>

          <div className="staraigc-portfolio-intro__brief staraigc-portfolio-intro__brief-reveal">
            <p>
              我们把技术的精准与创意的表达放进真实业务，交付不仅好看，
              也能持续创造价值的 AI 项目。
            </p>
            <Link href="/contact">
              开始项目
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </div>
        </div>

        <a className="staraigc-portfolio-intro__scroll" href="#portfolio-cases">
          <span>浏览案例</span>
          <ArrowDown aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
