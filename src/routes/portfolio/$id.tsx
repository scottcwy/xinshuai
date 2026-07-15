import { createFileRoute, notFound } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { PortfolioDetailBlock } from '@/blocks/staraigc/portfolio-page';
import { getPortfolioCase } from '@/content/staraigc/portfolio';

export const Route = createFileRoute('/portfolio/$id')({
  loader: ({ params }) => {
    const item = getPortfolioCase(params.id);
    if (!item) throw notFound();
    return item;
  },
  head: ({ loaderData }) =>
    staraigcHead(
      `/portfolio/${loaderData?.id ?? ''}`,
      loaderData ? `${loaderData.title}｜浮光AIGC` : '案例详情｜浮光AIGC',
      loaderData?.overview ?? '浮光AIGC商业落地案例详情。'
    ),
  component: () => <PortfolioDetailBlock item={Route.useLoaderData()} />,
});
