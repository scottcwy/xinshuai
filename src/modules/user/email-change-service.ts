import { createEmailVerificationToken } from 'better-auth/api';
import { verifyJWT } from 'better-auth/crypto';
import { and, asc, desc, eq, gte, lt, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { createEmailProvider } from '@/core/email/provider';
import { envConfigs } from '@/config';
import {
  auditLog,
  session as authSession,
  user,
  verification,
} from '@/config/db/schema';
import {
  requestAuditContext,
  writeAuditLogInTransaction,
} from '@/modules/audit/service';
import { getAllConfigs } from '@/modules/config/service';
import { getUuid } from '@/lib/hash';

export const EMAIL_CHANGE_IDENTIFIER_PREFIX = 'email-change:';
export const EMAIL_CHANGE_REQUEST_TYPE = 'email-change';
export const EMAIL_CHANGE_TTL_SECONDS = 3600;
export const EMAIL_CHANGE_MIN_INTERVAL_MS = 60 * 1000;
export const EMAIL_CHANGE_WINDOW_MS = 60 * 60 * 1000;
export const EMAIL_CHANGE_MAX_ATTEMPTS = 5;

type EmailChangeError = Error & { code: string };

function emailChangeError(code: string, message: string): EmailChangeError {
  const error = new Error(message) as EmailChangeError;
  error.code = code;
  return error;
}

function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length < 3 ||
    normalized.length > 320 ||
    !/^\S+@\S+\.\S+$/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export function maskEmail(value: string) {
  const [local = '', domain = ''] = value.toLowerCase().split('@');
  const maskedLocal =
    local.length <= 2
      ? `${local.slice(0, 1)}***`
      : `${local.slice(0, 1)}***${local.slice(-1)}`;
  return `${maskedLocal}@${domain}`;
}

function identifierForUser(userId: string) {
  return `${EMAIL_CHANGE_IDENTIFIER_PREFIX}${userId}`;
}

function lowerEmailCondition(column: typeof user.email, email: string) {
  return sql`lower(${column}) = ${email}`;
}

function getAuthSecret() {
  if (!envConfigs.auth_secret) {
    throw emailChangeError(
      'EMAIL_DELIVERY_UNAVAILABLE',
      '认证密钥未配置，暂时无法发送验证邮件'
    );
  }
  return envConfigs.auth_secret;
}

function verificationUrl(baseUrl: string, token: string) {
  const appBase = baseUrl.replace(/\/+$/, '').replace(/\/api\/auth$/, '');
  const callbackURL = encodeURIComponent(
    '/verify-email?email-change=completed'
  );
  return `${appBase}/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${callbackURL}`;
}

async function sendEmailChangeMessage(input: {
  to: string;
  token: string;
  configs: Record<string, string>;
}) {
  const emailContext = createEmailProvider(input.configs);
  if (!emailContext) return false;

  const appName = input.configs.app_name || envConfigs.app_name;
  const baseUrl =
    input.configs.auth_url || input.configs.app_url || envConfigs.app_url;
  const url = verificationUrl(baseUrl, input.token);
  const result = await emailContext.provider.sendEmail({
    from: emailContext.from,
    to: input.to,
    subject: `Confirm your new ${appName} email`,
    text: [
      `You requested to change the email address for ${appName}.`,
      '',
      'Open this link to confirm the new email address:',
      url,
      '',
      'This link expires in 1 hour. If you did not request this change, you can ignore this email.',
    ].join('\n'),
  });
  return result.success;
}

function getErrorCode(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'INTERNAL_ERROR';
}

export async function requestEmailChange(input: {
  userId: string;
  newEmail: string;
  request: Request;
}) {
  const newEmail = normalizeEmail(input.newEmail);
  if (!newEmail) {
    throw emailChangeError('EMAIL_CHANGE_INVALID', '新邮箱格式无效');
  }

  const configs = await getAllConfigs();
  const authSecret = getAuthSecret();

  const result = await db().transaction(async (tx: any) => {
    const [current] = await tx
      .select()
      .from(user)
      .where(eq(user.id, input.userId))
      .limit(1)
      .for('update');
    if (!current) {
      throw emailChangeError('UNAUTHORIZED', '登录已失效');
    }

    const currentEmail = normalizeEmail(current.email);
    if (!currentEmail || currentEmail === newEmail) {
      throw emailChangeError(
        'EMAIL_CHANGE_INVALID',
        '新邮箱不能与当前邮箱相同'
      );
    }

    const now = new Date();
    const hourAgo = new Date(now.getTime() - EMAIL_CHANGE_WINDOW_MS);
    const recentAttempts = await tx
      .select({ createdAt: auditLog.createdAt })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.actorId, input.userId),
          eq(auditLog.action, 'email_change.requested'),
          gte(auditLog.createdAt, hourAgo),
          lt(auditLog.createdAt, now)
        )
      )
      .orderBy(desc(auditLog.createdAt), asc(auditLog.id))
      .limit(EMAIL_CHANGE_MAX_ATTEMPTS)
      .for('update');
    const latestAttempt = recentAttempts[0]?.createdAt as Date | undefined;
    if (
      recentAttempts.length >= EMAIL_CHANGE_MAX_ATTEMPTS ||
      (latestAttempt &&
        now.getTime() - latestAttempt.getTime() < EMAIL_CHANGE_MIN_INTERVAL_MS)
    ) {
      throw emailChangeError(
        'EMAIL_CHANGE_RATE_LIMITED',
        '邮箱变更请求过于频繁，请稍后重试'
      );
    }

    const identifier = identifierForUser(input.userId);
    await tx
      .delete(verification)
      .where(eq(verification.identifier, identifier));

    const [occupied] = await tx
      .select({ id: user.id })
      .from(user)
      .where(lowerEmailCondition(user.email, newEmail))
      .limit(1)
      .for('update');

    if (occupied) {
      await writeAuditLogInTransaction(tx, {
        actorId: input.userId,
        action: 'email_change.requested',
        resourceType: 'user',
        resourceId: input.userId,
        before: { email: maskEmail(currentEmail) },
        after: { newEmail: maskEmail(newEmail), status: 'occupied' },
        auditContext: requestAuditContext(input.request),
      });
      return { status: 'pending' as const };
    }

    const token = await createEmailVerificationToken(
      authSecret,
      currentEmail,
      newEmail,
      EMAIL_CHANGE_TTL_SECONDS,
      { requestType: EMAIL_CHANGE_REQUEST_TYPE }
    );
    const expiresAt = new Date(now.getTime() + EMAIL_CHANGE_TTL_SECONDS * 1000);
    await tx.insert(verification).values({
      id: getUuid(),
      identifier,
      value: token,
      expiresAt,
    });

    let delivered = false;
    try {
      delivered = await sendEmailChangeMessage({
        to: newEmail,
        token,
        configs,
      });
    } catch {
      delivered = false;
    }

    if (!delivered) {
      await tx
        .delete(verification)
        .where(
          and(
            eq(verification.identifier, identifier),
            eq(verification.value, token)
          )
        );
      await writeAuditLogInTransaction(tx, {
        actorId: input.userId,
        action: 'email_change.requested',
        resourceType: 'user',
        resourceId: input.userId,
        before: { email: maskEmail(currentEmail) },
        after: { newEmail: maskEmail(newEmail), status: 'delivery_failed' },
        auditContext: requestAuditContext(input.request),
      });
      return { errorCode: 'EMAIL_DELIVERY_UNAVAILABLE' as const };
    }

    await writeAuditLogInTransaction(tx, {
      actorId: input.userId,
      action: 'email_change.requested',
      resourceType: 'user',
      resourceId: input.userId,
      before: { email: maskEmail(currentEmail) },
      after: { newEmail: maskEmail(newEmail), status: 'pending' },
      auditContext: requestAuditContext(input.request),
    });
    return { status: 'pending' as const };
  });

  if ('errorCode' in result) {
    throw emailChangeError(result.errorCode, '验证邮件服务暂不可用');
  }
  return result;
}

type EmailChangeTokenPayload = {
  email?: unknown;
  updateTo?: unknown;
  requestType?: unknown;
};

function decodeJwtPayload(token: string): EmailChangeTokenPayload | null {
  try {
    const encoded = token.split('.')[1];
    if (!encoded) return null;
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const binary = globalThis.atob(padded);
    const bytes = Uint8Array.from(binary, (character) =>
      character.charCodeAt(0)
    );
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object'
      ? (parsed as EmailChangeTokenPayload)
      : null;
  } catch {
    return null;
  }
}

export function isEmailChangeVerificationToken(token: string) {
  const payload = decodeJwtPayload(token);
  return (
    payload?.requestType === EMAIL_CHANGE_REQUEST_TYPE &&
    typeof payload.email === 'string' &&
    typeof payload.updateTo === 'string'
  );
}

export async function completeEmailChangeFromToken(
  token: string,
  request?: Request
) {
  const payload = decodeJwtPayload(token);
  if (!isEmailChangeVerificationToken(token)) return null;

  const oldEmail = normalizeEmail(payload?.email);
  const newEmail = normalizeEmail(payload?.updateTo);
  const verified = await verifyJWT<EmailChangeTokenPayload>(
    token,
    getAuthSecret()
  );
  if (
    !verified ||
    normalizeEmail(verified.email) !== oldEmail ||
    normalizeEmail(verified.updateTo) !== newEmail ||
    verified.requestType !== EMAIL_CHANGE_REQUEST_TYPE ||
    !oldEmail ||
    !newEmail
  ) {
    throw emailChangeError(
      'EMAIL_CHANGE_LINK_INVALID',
      '邮箱变更链接无效或已使用'
    );
  }

  const result = await db().transaction(async (tx: any) => {
    const [current] = await tx
      .select()
      .from(user)
      .where(lowerEmailCondition(user.email, oldEmail))
      .limit(1)
      .for('update');
    if (!current) return { invalid: true };

    const identifier = identifierForUser(current.id);
    const [pending] = await tx
      .select()
      .from(verification)
      .where(
        and(
          eq(verification.identifier, identifier),
          eq(verification.value, token)
        )
      )
      .limit(1)
      .for('update');
    if (!pending || pending.expiresAt.getTime() <= Date.now()) {
      if (pending) {
        await tx.delete(verification).where(eq(verification.id, pending.id));
      }
      return { invalid: true };
    }

    const [occupied] = await tx
      .select({ id: user.id })
      .from(user)
      .where(lowerEmailCondition(user.email, newEmail))
      .limit(1)
      .for('update');
    if (occupied && occupied.id !== current.id) {
      await tx.delete(verification).where(eq(verification.id, pending.id));
      return { invalid: true };
    }

    await tx.delete(verification).where(eq(verification.id, pending.id));
    await tx
      .update(user)
      .set({ email: newEmail, emailVerified: true })
      .where(eq(user.id, current.id));
    await tx.delete(authSession).where(eq(authSession.userId, current.id));
    await writeAuditLogInTransaction(tx, {
      actorId: current.id,
      action: 'email_change.completed',
      resourceType: 'user',
      resourceId: current.id,
      before: { email: maskEmail(oldEmail) },
      after: { email: maskEmail(newEmail) },
      auditContext: request ? requestAuditContext(request) : undefined,
    });
    return { invalid: false };
  });

  if (result.invalid) {
    throw emailChangeError(
      'EMAIL_CHANGE_LINK_INVALID',
      '邮箱变更链接无效或已使用'
    );
  }
  return { status: 'completed' as const };
}

export function emailChangeErrorResponse(error: unknown) {
  const code = getErrorCode(error);
  const message =
    typeof (error as { message?: unknown } | null)?.message === 'string'
      ? (error as { message: string }).message
      : '服务器内部错误';
  return { code, message } as const;
}
