import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { validateName } from '@/modules/user/profile-service';
import { createUser, listAdminUsers } from '@/modules/users/service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

function parseOptionalBoolean(value: string | null) {
  if (value === null) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('VALIDATION_ERROR');
}

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'users.read');

    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const searchValue = searchParams.get('search');
    const search = searchValue?.trim() || undefined;
    if (search && search.length > 100) {
      return respErr('VALIDATION_ERROR', 'search 不能超过100个字符');
    }

    const result = await listAdminUsers({
      page,
      pageSize,
      search,
      isActive: parseOptionalBoolean(searchParams.get('isActive')),
      emailVerified: parseOptionalBoolean(searchParams.get('emailVerified')),
      roleId: searchParams.get('roleId')?.trim() || undefined,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return respondError(error);
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isCreateUserBody(value: unknown): value is {
  name: string;
  email: string;
  password: string;
  currentPassword: string;
} {
  if (!value || typeof value !== 'object') return false;
  const keys = Object.keys(value);
  if (
    keys.some(
      (key) => !['name', 'email', 'password', 'currentPassword'].includes(key)
    )
  ) {
    return false;
  }
  const body = value as Record<string, unknown>;
  return (
    typeof body.name === 'string' &&
    typeof body.email === 'string' &&
    typeof body.password === 'string' &&
    typeof body.currentPassword === 'string'
  );
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'users.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    if (
      !(await enforceDbRateLimit({
        key: `admin:user-create:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 10,
      }))
    ) {
      return respErr('RATE_LIMITED', '创建账号过于频繁，请稍后重试');
    }

    const body = await request.json().catch(() => null);
    if (!isCreateUserBody(body)) {
      return respErr(
        'VALIDATION_ERROR',
        '请求必须包含 name、email、password 和 currentPassword'
      );
    }

    let name: string;
    try {
      name = validateName(body.name);
    } catch (error) {
      const message =
        typeof (error as { message?: unknown } | null)?.message === 'string'
          ? (error as { message: string }).message
          : '名称无效';
      return respErr('VALIDATION_ERROR', message);
    }

    const email = body.email.trim().toLowerCase();
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return respErr('VALIDATION_ERROR', '邮箱格式不正确');
    }
    if (body.password.length < 8) {
      return respErr('VALIDATION_ERROR', '密码至少需要8个字符');
    }

    await verifyCurrentPassword(request, body.currentPassword);
    return respData(
      await createUser({
        actorId: current.user.id,
        request,
        name,
        email,
        password: body.password,
      })
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/users/')({
  server: {
    handlers: { GET, POST },
  },
});
