import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { TeamPageBlock } from '@/blocks/staraigc/team-page';

export const Route = createFileRoute('/team/')({
  head: () =>
    staraigcHead(
      '/team',
      '我们的团队｜浮光AIGC',
      '认识浮光AIGC的 AIGC 导演、讲师与创作团队。'
    ),
  component: TeamPageBlock,
});
