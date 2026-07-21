import { createFileRoute } from '@tanstack/react-router';
import { eq } from 'drizzle-orm';

import { getAuth } from '@/core/auth';
import { db } from '@/core/db';
import { user } from '@/config/db/schema';
import {
  consume,
  CreditTransactionScene,
  getBalance,
  grant,
} from '@/modules/credits/service';
import { hasPermission } from '@/modules/rbac/service';
import { respData, respErr } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) return respErr('登录状态已失效');

    const isAdmin = await hasPermission(session.user.id, 'admin.*');
    if (!isAdmin) return respErr('无权访问');

    const body = await request.json().catch(() => ({}));
    const { userId, action, credits, description } = body as {
      userId?: string;
      action?: 'grant' | 'deduct';
      credits?: number;
      description?: string;
    };

    if (!userId) return respErr('缺少 userId');
    if (action !== 'grant' && action !== 'deduct')
      return respErr('操作类型无效');
    const amount = Number(credits);
    if (!Number.isFinite(amount) || amount <= 0) return respErr('额度数量无效');

    const [target] = await db()
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!target) return respErr('用户不存在');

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
      if (!result.success) return respErr('额度余额不足');
    }

    const balance = await getBalance(userId);
    return respData({ balance });
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

export const Route = createFileRoute('/api/admin/users/credits')({
  server: {
    handlers: { POST },
  },
});
