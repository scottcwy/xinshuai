import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { PublicTeamDetailPage } from '@/blocks/staraigc/team-page';

export const Route = createFileRoute('/team/$id')({
  head: ({ params }) =>
    staraigcHead(
      `/team/${params.id}`,
      '团队详情｜浮光AIGC',
      '浮光AIGC团队成员详情。'
    ),
  component: () => <PublicTeamDetailPage memberId={Route.useParams().id} />,
});
