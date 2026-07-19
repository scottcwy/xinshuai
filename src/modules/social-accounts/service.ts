import { and, asc, count, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { socialAccount } from '@/config/db/schema';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import {
  assertPublicImageAsset,
  publicImageMap,
} from '@/modules/public-content/media';
import {
  parseBooleanFilter,
  parseSocialAccountCreate,
  parseSocialAccountPatch,
} from '@/modules/public-content/policy';
import { getUuid } from '@/lib/hash';

import { toPublicSocialAccount } from './public-policy';

type SocialError = Error & { code: string };
function socialError(code: string, message: string): SocialError {
  const error = new Error(message) as SocialError;
  error.code = code;
  return error;
}
function adminSocial(row: any) {
  return { ...row };
}
async function getSocialOrThrow(tx: any, id: string, includeDeleted = false) {
  const [row] = await tx
    .select()
    .from(socialAccount)
    .where(
      includeDeleted
        ? eq(socialAccount.id, id)
        : and(eq(socialAccount.id, id), isNull(socialAccount.deletedAt))
    )
    .limit(1);
  if (!row) throw socialError('NOT_FOUND', '社交账号不存在');
  return row;
}
export async function listAdminSocialAccounts(input: {
  page: number;
  pageSize: number;
  isActive?: boolean;
}) {
  return db().transaction(async (tx: any) => {
    const conditions = [isNull(socialAccount.deletedAt)];
    if (input.isActive !== undefined)
      conditions.push(eq(socialAccount.isActive, input.isActive));
    const where = and(...conditions);
    const [total] = await tx
      .select({ count: count() })
      .from(socialAccount)
      .where(where);
    const rows = await tx
      .select()
      .from(socialAccount)
      .where(where)
      .orderBy(asc(socialAccount.sortOrder), asc(socialAccount.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items: rows.map(adminSocial), total: Number(total?.count || 0) };
  });
}
export async function getAdminSocialAccount(id: string) {
  return adminSocial(await getSocialOrThrow(db(), id));
}
export async function createSocialAccount(input: {
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parseSocialAccountCreate(input.value);
  return db().transaction(async (tx: any) => {
    await assertPublicImageAsset(tx, value.logoImageAssetId);
    const id = getUuid();
    await tx.insert(socialAccount).values({ id, ...value });
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'social_account.created',
      resourceType: 'social_account',
      resourceId: id,
      after: { isActive: value.isActive },
      auditContext: input.auditContext,
    });
    return adminSocial(await getSocialOrThrow(tx, id));
  });
}
export async function updateSocialAccount(input: {
  accountId: string;
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parseSocialAccountPatch(input.value);
  return db().transaction(async (tx: any) => {
    const before = await getSocialOrThrow(tx, input.accountId);
    if (value.logoImageAssetId !== undefined)
      await assertPublicImageAsset(tx, value.logoImageAssetId);
    if (Object.keys(value).length > 0)
      await tx
        .update(socialAccount)
        .set(value)
        .where(eq(socialAccount.id, input.accountId));
    if (Object.keys(value).length > 0)
      await writeAuditLogInTransaction(tx, {
        actorId: input.actorId,
        action: 'social_account.updated',
        resourceType: 'social_account',
        resourceId: input.accountId,
        before: { isActive: before.isActive },
        after: { isActive: value.isActive ?? before.isActive },
        auditContext: input.auditContext,
      });
    return adminSocial(await getSocialOrThrow(tx, input.accountId));
  });
}
export async function deleteSocialAccount(input: {
  accountId: string;
  actorId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const before = await getSocialOrThrow(tx, input.accountId, true);
    if (before.deletedAt) return adminSocial(before);
    await tx
      .update(socialAccount)
      .set({ deletedAt: new Date(), isActive: false })
      .where(eq(socialAccount.id, input.accountId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'social_account.deleted',
      resourceType: 'social_account',
      resourceId: input.accountId,
      before: { isActive: before.isActive, deletedAt: null },
      after: { isActive: false, deletedAt: 'set' },
      auditContext: input.auditContext,
    });
    return adminSocial(await getSocialOrThrow(tx, input.accountId, true));
  });
}
export async function listPublicSocialAccounts(input: {
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const where = and(
      eq(socialAccount.isActive, true),
      isNull(socialAccount.deletedAt)
    );
    const [total] = await tx
      .select({ count: count() })
      .from(socialAccount)
      .where(where);
    const rows = await tx
      .select()
      .from(socialAccount)
      .where(where)
      .orderBy(asc(socialAccount.sortOrder), asc(socialAccount.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    const images = await publicImageMap(
      tx,
      rows.map((row: any) => row.logoImageAssetId)
    );
    return {
      items: rows.map((row: any) =>
        toPublicSocialAccount({
          ...row,
          logoImage: row.logoImageAssetId
            ? images.get(row.logoImageAssetId) || null
            : null,
        })
      ),
      total: Number(total?.count || 0),
    };
  });
}
