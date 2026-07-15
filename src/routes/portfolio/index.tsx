import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { PortfolioPageBlock } from '@/blocks/staraigc/portfolio-page';

export const Route = createFileRoute('/portfolio/')({
  head: () =>
    staraigcHead(
      '/portfolio',
      '案例中心｜星枢 AI',
      '探索星枢 AI 的工作流自动化与商业影像案例。'
    ),
  component: PortfolioPageBlock,
});
