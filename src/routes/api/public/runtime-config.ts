import { createFileRoute } from '@tanstack/react-router';

import { getPublicRuntimeConfigs } from '@/modules/config/service';
import { respData } from '@/lib/resp';

async function GET() {
  return respData(await getPublicRuntimeConfigs(), {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export const Route = createFileRoute('/api/public/runtime-config')({
  server: { handlers: { GET } },
});
