import { eq } from 'drizzle-orm';

import { db } from '@/core/db';
import { user } from '@/config/db/schema';
import {
  requestAuditContext,
  writeAuditLogInTransaction,
} from '@/modules/audit/service';

// ─── Error helpers ────────────────────────────────────────────────────────

type ProfileError = Error & { code: string };

function profileError(code: string, message: string): ProfileError {
  const error = new Error(message) as ProfileError;
  error.code = code;
  return error;
}

// ─── Frozen profile field projection ──────────────────────────────────────

interface Profile {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toProfile(row: typeof user.$inferSelect): Profile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ─── Name validation ──────────────────────────────────────────────────────

// Reject: empty after trim, whitespace-only, control chars (< 0x20 except
// 0x09, 0x0A, 0x0D), HTML tags.
const HTML_TAG = /<\/?[a-zA-Z][^>]*>/;
const CONTROL = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

function validateName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw profileError('PROFILE_NAME_INVALID', '名称必须是字符串');
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw profileError('PROFILE_NAME_INVALID', '名称不能为空');
  }
  if (trimmed.length > 100) {
    throw profileError('PROFILE_NAME_INVALID', '名称不能超过100个字符');
  }
  if (CONTROL.test(trimmed)) {
    throw profileError('PROFILE_NAME_INVALID', '名称包含无效控制字符');
  }
  if (HTML_TAG.test(trimmed)) {
    throw profileError('PROFILE_NAME_INVALID', '名称不能包含HTML标签');
  }
  return trimmed;
}

// ─── Public API ────────────────────────────────────────────────────────

export async function getProfile(userId: string): Promise<Profile> {
  const [row] = await db()
    .select()
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  if (!row) {
    throw profileError('UNAUTHORIZED', '登录已失效');
  }

  return toProfile(row);
}

export async function updateProfile(
  userId: string,
  body: { name: string },
  request: Request
): Promise<Profile> {
  const newName = validateName(body.name);

  const row = await db().transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);

    if (!current) {
      throw profileError('UNAUTHORIZED', '登录已失效');
    }

    // Idempotent: no-op when name is unchanged
    if (current.name === newName) {
      return current;
    }

    await tx.update(user).set({ name: newName }).where(eq(user.id, userId));

    await writeAuditLogInTransaction(tx, {
      actorId: userId,
      action: 'profile.update',
      resourceType: 'user',
      resourceId: userId,
      before: { name: current.name },
      after: { name: newName },
      auditContext: requestAuditContext(request),
    });

    return { ...current, name: newName };
  });

  return toProfile(row);
}

// ─── Http error mapping ───────────────────────────────────────────────────

export function profileErrorResponse(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  // respErr handles the status mapping; we just forward the code+message
  return { code, message } as const;
}
