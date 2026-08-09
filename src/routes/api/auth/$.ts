import { createFileRoute } from '@tanstack/react-router';

import { getAuth } from '@/core/auth';
import { requestAuditContext, writeAuditLog } from '@/modules/audit/service';
import { getAuthConfigs } from '@/modules/config/service';
import { sha256Hex } from '@/lib/hash';
import { enforceDbRateLimit, resetDbRateLimit } from '@/lib/rate-limit-db';

// 生产加固批次 B（B3/B4）：认证限流与审计包装层。
// - 敏感端点先走 PostgreSQL 共享限流，超限返回 429 且不进入 better-auth。
// - body 只读一次：读取前必须 request.clone()，原始 request 原样转发。
// - handler 返回后写认证审计；审计失败 catch，不阻断认证主流程。
// 限流 IP 可信依赖批次 A 的 A3（Caddy X-Forwarded-For 覆盖）。

const AUTH_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

type AuthRateLimitConfig = {
  limit: number;
  // 4.1 维度表：登录/密码重置按 ip + emailHash；注册/验证邮件按 ip，
  // 否则攻击者可用不同邮箱绕过单 IP 注册/验证配额。
  includeEmailHash: boolean;
};

const AUTH_RATE_LIMITS: Record<string, AuthRateLimitConfig> = {
  'sign-in/email': { limit: 5, includeEmailHash: true },
  'sign-up/email': { limit: 10, includeEmailHash: false },
  'reset-password/request': { limit: 5, includeEmailHash: true },
  'verify-email': { limit: 10, includeEmailHash: false },
};

const AUTH_AUDIT_ACTIONS: Record<string, string> = {
  'sign-in/email': 'auth.login',
  'sign-up/email': 'auth.register',
  'sign-out': 'auth.logout',
  'sign-out/all': 'auth.logout',
  'reset-password/request': 'auth.password_reset_request',
  'verify-email': 'auth.email_verified',
};

function authActionFromUrl(request: Request): string {
  const { pathname } = new URL(request.url);
  const prefix = '/api/auth/';
  return pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
}

/** 读取 clone 的 JSON body；只取 email 并哈希，原始 request 不被消费。 */
async function emailHashForRequest(request: Request): Promise<string | null> {
  try {
    const body = await request.clone().json();
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    if (!email) return null;
    return sha256Hex(email.toLowerCase());
  } catch {
    return null;
  }
}

async function writeAuthAudit(input: {
  action: string;
  outcome: 'success' | 'failed' | 'limited';
  emailHash: string | null;
  request: Request;
  actorId?: string | null;
}) {
  try {
    await writeAuditLog({
      actorId: input.actorId ?? null,
      action: input.action,
      resourceType: 'auth',
      resourceId: input.actorId || input.emailHash || 'anonymous',
      after: {
        outcome: input.outcome,
        emailHash: input.emailHash,
      },
      auditContext: requestAuditContext(input.request),
    });
  } catch (error) {
    // 审计写入失败不得阻断认证主流程（B4）。
    console.error(
      JSON.stringify({
        code: 'AUTH_AUDIT_WRITE_FAILED',
        message: error instanceof Error ? error.message : '认证审计写入失败',
        action: input.action,
      })
    );
  }
}

async function handle(request: Request) {
  const action = authActionFromUrl(request);
  const rateLimitConfig = AUTH_RATE_LIMITS[action];
  let emailHash: string | null = null;
  let ip: string | null = null;
  let rateLimitKey: string | null = null;

  if (rateLimitConfig) {
    emailHash = await emailHashForRequest(request);
    ip = requestAuditContext(request).ip || null;
    rateLimitKey = rateLimitConfig.includeEmailHash
      ? `auth:${action}:${ip || 'unknown'}:${emailHash || ''}`
      : `auth:${action}:${ip || 'unknown'}`;
    const allowed = await enforceDbRateLimit({
      key: rateLimitKey,
      windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
      limit: rateLimitConfig.limit,
    });
    if (!allowed) {
      await writeAuthAudit({
        action: 'auth.rate_limited',
        outcome: 'limited',
        emailHash,
        request,
      });
      return Response.json(
        { error: 'RATE_LIMITED', message: '请求过于频繁，请稍后重试' },
        {
          status: 429,
          headers: {
            'cache-control': 'no-store',
            'retry-after': String(Math.ceil(AUTH_RATE_LIMIT_WINDOW_MS / 1000)),
          },
        }
      );
    }
  }

  const configs = await getAuthConfigs();
  const auth = getAuth(configs);

  const auditAction = AUTH_AUDIT_ACTIONS[action];
  let actorId: string | null = null;
  if (auditAction === 'auth.logout') {
    // 已登录操作尽量解析 actorId；失败按匿名处理，不阻断退出。
    try {
      const session = await auth.api.getSession({ headers: request.headers });
      actorId = session?.user?.id || null;
    } catch {
      actorId = null;
    }
  }

  const response = await auth.handler(request);

  if (auditAction) {
    if (rateLimitConfig) {
      emailHash = await emailHashForRequest(request);
    }
    await writeAuthAudit({
      action: auditAction,
      outcome: response.status < 400 ? 'success' : 'failed',
      emailHash,
      request,
      actorId,
    });
  }

  // 登录成功清空该 key 计数：防爆破针对失败尝试，正常重复登录不累积。
  if (action === 'sign-in/email' && rateLimitKey && response.status < 400) {
    await resetDbRateLimit(rateLimitKey);
  }

  return response;
}

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
