import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { AcademyPageBlock } from '@/blocks/staraigc/academy-page';

export const Route = createFileRoute('/academy')({
  head: () =>
    staraigcHead(
      '/academy',
      'AIGC 学院｜浮光AIGC',
      '通过项目实战把提示、工作流与人的判断组织成可复用的 AI 创作能力。'
    ),
  component: AcademyPageBlock,
});
