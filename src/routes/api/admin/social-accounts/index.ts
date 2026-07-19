import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { parseBooleanFilter } from '@/modules/public-content/policy';
import {
  createSocialAccount,
  listAdminSocialAccounts,
} from '@/modules/social-accounts/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'site-content.read');
    const url = new URL(request.url);
    const { page, pageSize } = parsePageParams(url.searchParams);
    const result = await listAdminSocialAccounts({
      page,
      pageSize,
      isActive: parseBooleanFilter(
        url.searchParams.get('isActive'),
        'SOCIAL_ACCOUNT_INVALID'
      ),
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respErr('SOCIAL_ACCOUNT_INVALID', '社交账号字段无效');
    }
    return respData(
      await createSocialAccount({
        actorId: current.user.id,
        value: body,
        auditContext: requestAuditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/social-accounts/')({
  server: { handlers: { GET, POST } },
});
