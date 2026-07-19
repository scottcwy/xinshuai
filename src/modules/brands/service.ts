import { and, asc, count, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { brand } from '@/config/db/schema';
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
  parseBrandCreate,
  parseBrandPatch,
} from '@/modules/public-content/policy';
import { getUuid } from '@/lib/hash';

import { toPublicBrand } from './public-policy';

type BrandError = Error & { code: string };
function brandError(code: string, message: string): BrandError {
  const error = new Error(message) as BrandError;
  error.code = code;
  return error;
}

function adminBrand(row: any) {
  return { ...row };
}

async function getBrandOrThrow(tx: any, id: string, includeDeleted = false) {
  const [row] = await tx
    .select()
    .from(brand)
    .where(
      includeDeleted
        ? eq(brand.id, id)
        : and(eq(brand.id, id), isNull(brand.deletedAt))
    )
    .limit(1);
  if (!row) throw brandError('NOT_FOUND', '品牌不存在');
  return row;
}

export async function listAdminBrands(input: {
  page: number;
  pageSize: number;
  isActive?: boolean;
}) {
  return db().transaction(async (tx: any) => {
    const conditions = [isNull(brand.deletedAt)];
    if (input.isActive !== undefined)
      conditions.push(eq(brand.isActive, input.isActive));
    const where = and(...conditions);
    const [total] = await tx
      .select({ count: count() })
      .from(brand)
      .where(where);
    const rows = await tx
      .select()
      .from(brand)
      .where(where)
      .orderBy(asc(brand.sortOrder), asc(brand.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items: rows.map(adminBrand), total: Number(total?.count || 0) };
  });
}
export async function getAdminBrand(id: string) {
  return adminBrand(await getBrandOrThrow(db(), id));
}
export async function createBrand(input: {
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parseBrandCreate(input.value);
  return db().transaction(async (tx: any) => {
    await assertPublicImageAsset(tx, value.logoImageAssetId);
    const id = getUuid();
    await tx.insert(brand).values({ id, ...value });
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'brand.created',
      resourceType: 'brand',
      resourceId: id,
      after: { isActive: value.isActive },
      auditContext: input.auditContext,
    });
    return adminBrand(await getBrandOrThrow(tx, id));
  });
}
export async function updateBrand(input: {
  brandId: string;
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parseBrandPatch(input.value);
  return db().transaction(async (tx: any) => {
    const before = await getBrandOrThrow(tx, input.brandId);
    if (value.logoImageAssetId !== undefined)
      await assertPublicImageAsset(tx, value.logoImageAssetId);
    if (Object.keys(value).length > 0)
      await tx.update(brand).set(value).where(eq(brand.id, input.brandId));
    if (Object.keys(value).length > 0)
      await writeAuditLogInTransaction(tx, {
        actorId: input.actorId,
        action: 'brand.updated',
        resourceType: 'brand',
        resourceId: input.brandId,
        before: { isActive: before.isActive },
        after: { isActive: value.isActive ?? before.isActive },
        auditContext: input.auditContext,
      });
    return adminBrand(await getBrandOrThrow(tx, input.brandId));
  });
}
export async function deleteBrand(input: {
  brandId: string;
  actorId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const before = await getBrandOrThrow(tx, input.brandId, true);
    if (before.deletedAt) return adminBrand(before);
    await tx
      .update(brand)
      .set({ deletedAt: new Date(), isActive: false })
      .where(eq(brand.id, input.brandId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'brand.deleted',
      resourceType: 'brand',
      resourceId: input.brandId,
      before: { isActive: before.isActive, deletedAt: null },
      after: { isActive: false, deletedAt: 'set' },
      auditContext: input.auditContext,
    });
    return adminBrand(await getBrandOrThrow(tx, input.brandId, true));
  });
}
export async function listPublicBrands(input: {
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const where = and(eq(brand.isActive, true), isNull(brand.deletedAt));
    const [total] = await tx
      .select({ count: count() })
      .from(brand)
      .where(where);
    const rows = await tx
      .select()
      .from(brand)
      .where(where)
      .orderBy(asc(brand.sortOrder), asc(brand.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    const images = await publicImageMap(
      tx,
      rows.map((row: any) => row.logoImageAssetId)
    );
    return {
      items: rows.map((row: any) =>
        toPublicBrand({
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
