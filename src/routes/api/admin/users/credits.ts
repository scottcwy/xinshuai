import { createFileRoute } from '@tanstack/react-router';
import { eq } from 'drizzle-orm';

import { requireAdminPermission } from '@/core/auth/session';
import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { user } from '@/config/db/schema';
import {
  consume,
  CreditTransactionScene,
  getBalance,
  grant,
} from '@/modules/credits/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'credits.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => ({}));
    const { userId, action, credits, description } = body as {
      userId?: string;
      action?: 'grant' | 'deduct';
      credits?: number;
      description?: string;
    };

    if (!userId) return respErr('VALIDATION_ERROR', '缺少 userId');
    if (action !== 'grant' && action !== 'deduct')
      return respErr('VALIDATION_ERROR', '操作类型无效');
    const amount = Number(credits);
    if (!Number.isFinite(amount) || amount <= 0)
      return respErr('VALIDATION_ERROR', '额度数量无效');

    const [target] = await db()
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!target) return respErr('USER_NOT_FOUND', '用户不存在');

    if (action === 'grant') {
      await grant({
        userId,
        userEmail: target.email,
        credits: amount,
        description: description || '管理员授予',
        scene: CreditTransactionScene.GIFT,
      });
    } else {
      const result = await consume({
        userId,
        userEmail: target.email,
        credits: amount,
        scene: 'admin_deduct',
        description: description || '管理员扣除',
      });
      if (!result.success)
        return respErr('UNPROCESSABLE_ENTITY', '额度余额不足');
    }

    const balance = await getBalance(userId);
    return respData({ balance });
  } catch (error) {
    console.error('update user credits failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/users/credits')({
  server: {
    handlers: { POST },
  },
});
