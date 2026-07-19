import { createFileRoute } from '@tanstack/react-router';

import { publicContentErrorResponse } from '@/modules/public-content/http';
import { createInquiry } from '@/modules/inquiries/service';
import { respData } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  try {
    const body = await request.json().catch(() => null);
    const result = await createInquiry({ value: body, request });
    return respData(result, { status: 201 });
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/inquiries')({
  server: { handlers: { POST } },
});
