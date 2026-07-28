import { createFileRoute } from '@tanstack/react-router';

import { staraigcHead } from '@/lib/staraigc-meta';
import { PublicPortfolioDetailPage } from '@/blocks/staraigc/portfolio-page';

export const Route = createFileRoute('/portfolio/$id')({
  head: ({ params }) =>
    staraigcHead(
      `/portfolio/${params.id}`,
      '案例详情｜浮光AIGC',
      '浮光AIGC商业落地案例详情。'
    ),
  component: () => <PublicPortfolioDetailPage caseId={Route.useParams().id} />,
});
