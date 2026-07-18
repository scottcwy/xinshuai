import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { PortfolioPageBlock } from '@/blocks/staraigc/portfolio-page';

export const Route = createFileRoute('/portfolio/')({
  head: () =>
    staraigcHead(
      '/portfolio',
      '浮光TV｜浮光AIGC',
      '探索浮光AIGC从策略、脚本、分镜到生成与后期的 AIGC 商业影像案例。'
    ),
  component: PortfolioPageBlock,
});
