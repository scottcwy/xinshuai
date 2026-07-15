import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { AcademyPageBlock } from '@/blocks/staraigc/academy-page';

export const Route = createFileRoute('/academy')({
  head: () =>
    staraigcHead(
      '/academy',
      'AIGC 学院｜浮光AIGC',
      '掌握最新 AI 技能，洞察行业前沿动态。'
    ),
  component: AcademyPageBlock,
});
