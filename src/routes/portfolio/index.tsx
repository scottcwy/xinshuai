import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { PortfolioPageBlock } from '@/blocks/staraigc/portfolio-page';

export const Route = createFileRoute('/portfolio/')({
  head: () =>
    staraigcHead(
      '/portfolio',
      '浮光TV｜浮光AIGC',
      '探索浮光AIGC的工作流自动化与商业影像案例。'
    ),
  component: PortfolioPageBlock,
});
