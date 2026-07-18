import { createFileRoute, notFound } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { TeamDetailBlock } from '@/blocks/staraigc/team-page';
import { getTeamMember } from '@/content/staraigc/team';

export const Route = createFileRoute('/team/$id')({
  loader: ({ params }) => {
    const member = getTeamMember(params.id);
    if (!member) throw notFound();
    return member;
  },
  head: ({ loaderData }) =>
    staraigcHead(
      `/team/${loaderData?.id ?? ''}`,
      loaderData ? `${loaderData.name}｜浮光AIGC团队` : '团队详情｜浮光AIGC',
      loaderData?.bio ?? '浮光AIGC团队成员详情。'
    ),
  component: () => <TeamDetailBlock member={Route.useLoaderData()} />,
});
