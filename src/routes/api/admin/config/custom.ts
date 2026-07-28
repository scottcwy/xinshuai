import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  getCustomConfigs,
  replaceCustomConfigs,
  type CustomConfig,
} from '@/modules/config/service';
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

    const configs = await getCustomConfigs();
    return respData(configs, noStore);
  } catch (error) {
    console.error('get custom config failed', error);
    return respErrorFromUnknown(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requireAdminPermission(request, 'settings.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || !Array.isArray(body.configs)) {
      return respErr('VALIDATION_ERROR', 'configs 必须是数组');
    }
    const configs = body.configs as CustomConfig[];

    await replaceCustomConfigs(configs, {
      actorId: current.user.id,
      auditContext: requestAuditContext(request),
    });
    return respOk(noStore);
  } catch (error) {
    console.error('save custom config failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/config/custom')({
  server: {
    handlers: { GET, POST },
  },
});
