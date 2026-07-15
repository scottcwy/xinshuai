import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { AboutPageBlock } from '@/blocks/staraigc/about-page';

export const Route = createFileRoute('/about')({
  head: () =>
    staraigcHead(
      '/about',
      '关于星枢 AI｜AI 应用落地团队',
      '了解星枢 AI 的业务方法、服务场景与核心能力。'
    ),
  component: AboutPageBlock,
});
