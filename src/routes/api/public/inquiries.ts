import { createFileRoute } from '@tanstack/react-router';

import { publicContentErrorResponse } from '@/modules/public-content/http';
import { createInquiry } from '@/modules/inquiries/service';
import { enforceMinIntervalRateLimit } from '@/lib/rate-limit';
import { respData, respErr } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  const limited = enforceMinIntervalRateLimit(request, {
    intervalMs: 500,
    keyPrefix: 'public-inquiry-challenge',
  });
  if (limited) {
    return respErr('INQUIRY_RATE_LIMITED', {
      status: 429,
      headers: limited.headers,
    });
  }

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
