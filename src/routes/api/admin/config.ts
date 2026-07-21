import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { getAdminConfigs, saveConfigs } from '@/modules/config/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown, respOk } from '@/lib/resp';

const noStore = {
  headers: {
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  },
};

async function GET({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'settings.read');

    // Masked + protected-keys-stripped view — never send raw configs to a client.
    const configs = await getAdminConfigs();
    return respData(configs, noStore);
  } catch (error) {
    console.error('get admin config failed', error);
    return respErrorFromUnknown(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'settings.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求数据格式无效');
    }

    await saveConfigs(body);
    return respOk(noStore);
  } catch (error) {
    console.error('save admin config failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/config')({
  server: {
    handlers: { GET, POST },
  },
});
