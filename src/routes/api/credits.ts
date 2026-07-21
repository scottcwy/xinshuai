import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { getBalance, getHistory } from '@/modules/credits/service';
import { respData, respErrorFromUnknown } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);

    const [balance, history] = await Promise.all([
      getBalance(current.user.id),
      getHistory(current.user.id),
    ]);

    return respData({ balance, history });
  } catch (error) {
    console.error('get user credits failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/credits')({
  server: {
    handlers: { GET },
  },
});
