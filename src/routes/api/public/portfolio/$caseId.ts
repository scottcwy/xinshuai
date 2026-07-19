import { createFileRoute } from '@tanstack/react-router';

import { publicContentErrorResponse } from '@/modules/public-content/http';
import { getPublicPortfolio } from '@/modules/portfolio/service';
import { respData } from '@/lib/resp';

async function GET({ params }: { params: { caseId: string } }) {
  try {
    return respData(await getPublicPortfolio(params.caseId));
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/portfolio/$caseId')({
  server: { handlers: { GET } },
});
