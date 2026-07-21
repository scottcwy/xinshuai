import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { redeemInviteCode } from '@/modules/invite-codes/service';
import { enforceMinIntervalRateLimit } from '@/lib/rate-limit';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  const limited = enforceMinIntervalRateLimit(request, {
    intervalMs: 1000,
    keyPrefix: 'invite-redeem',
  });
  if (limited) return limited;

  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => ({}));
    const code = String(body?.code || '').trim();
    if (!code) return respErr('VALIDATION_ERROR', 'Invite code is required');

    const result = await redeemInviteCode({
      userId: current.user.id,
      code,
    });

    if (!result.ok) {
      return respErr('VALIDATION_ERROR', result.error || 'Invalid invite code');
    }

    return respData({ trialEndsAt: result.trialEndsAt });
  } catch (e) {
    console.log('redeem invite code failed:', e);
    return respErrorFromUnknown(e);
  }
}

export const Route = createFileRoute('/api/invite-codes/redeem')({
  server: {
    handlers: { POST },
  },
});
