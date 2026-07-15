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
      loaderData ? `${loaderData.name}｜星枢 AI 团队` : '团队详情｜星枢 AI',
      loaderData?.bio ?? '星枢 AI 团队成员详情。'
    ),
  component: () => <TeamDetailBlock member={Route.useLoaderData()} />,
});
