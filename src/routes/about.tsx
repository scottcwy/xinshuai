import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { AboutPageBlock } from '@/blocks/staraigc/about-page';

export const Route = createFileRoute('/about')({
  head: () =>
    staraigcHead(
      '/about',
      '关于浮光AIGC｜AI 应用落地团队',
      '了解浮光AIGC的业务方法、服务场景与核心能力。'
    ),
  component: AboutPageBlock,
});
