import { and, asc, count, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  auditLog,
  mediaAsset,
  portfolioCase,
  teamMemberPortfolioCase,
} from '@/config/db/schema';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import { isManagedHlsAssetKeySet } from '@/modules/media/keys';
import {
  assertPrivateVideoAsset,
  assertPublicImageAsset,
  publicImageMap,
} from '@/modules/public-content/media';
import {
  assertUniqueIds,
  parseBooleanFilter,
  parseCategory,
  parsePortfolioCreate,
  parsePortfolioPatch,
  parseSections,
} from '@/modules/public-content/policy';
import { getUuid } from '@/lib/hash';

import { toPublicCaseDetail, toPublicCaseSummary } from './public-policy';

type PortfolioError = Error & { code: string };

function portfolioError(code: string, message: string): PortfolioError {
  const error = new Error(message) as PortfolioError;
  error.code = code;
  return error;
}

const activeWhere = (id?: string) =>
  id
    ? and(
        eq(portfolioCase.id, id),
        eq(portfolioCase.isActive, true),
        isNull(portfolioCase.deletedAt)
      )
    : and(eq(portfolioCase.isActive, true), isNull(portfolioCase.deletedAt));

function adminCase(row: any) {
  return {
    id: row.id,
    category: row.category,
    classification: row.classification,
    title: row.title,
    client: row.client,
    completedMonth: row.completedMonth,
    lead: row.lead,
    coverImageAssetId: row.coverImageAssetId,
    videoAssetId: row.videoAssetId,
    overview: row.overview,
    sections: parseSections(row.sectionsJson),
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

async function getCaseOrThrow(tx: any, caseId: string, includeDeleted = false) {
  const [row] = await tx
    .select()
    .from(portfolioCase)
    .where(
      includeDeleted
        ? eq(portfolioCase.id, caseId)
        : and(eq(portfolioCase.id, caseId), isNull(portfolioCase.deletedAt))
    )
    .limit(1);
  if (!row) throw portfolioError('NOT_FOUND', '案例不存在');
  return row;
}

async function validateAssetReferences(tx: any, value: any) {
  await assertPublicImageAsset(tx, value.coverImageAssetId ?? null);
  await assertPrivateVideoAsset(tx, value.videoAssetId ?? null);
}

export async function listAdminPortfolio(input: {
  page: number;
  pageSize: number;
  isActive?: boolean;
}) {
  return db().transaction(async (tx: any) => {
    const conditions = [isNull(portfolioCase.deletedAt)];
    if (input.isActive !== undefined) {
      conditions.push(eq(portfolioCase.isActive, input.isActive));
    }
    const where = and(...conditions);
    const [total] = await tx
      .select({ count: count() })
      .from(portfolioCase)
      .where(where);
    const rows = await tx
      .select()
      .from(portfolioCase)
      .where(where)
      .orderBy(asc(portfolioCase.sortOrder), asc(portfolioCase.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items: rows.map(adminCase), total: Number(total?.count || 0) };
  });
}

export async function getAdminPortfolio(caseId: string) {
  const row = await getCaseOrThrow(db(), caseId);
  return adminCase(row);
}

export async function createPortfolio(input: {
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parsePortfolioCreate(input.value);
  return db().transaction(async (tx: any) => {
    await validateAssetReferences(tx, value);
    const id = getUuid();
    await tx.insert(portfolioCase).values({
      id,
      category: value.category,
      classification: value.classification,
      title: value.title,
      client: value.client,
      completedMonth: value.completedMonth,
      lead: value.lead,
      coverImageAssetId: value.coverImageAssetId,
      videoAssetId: value.videoAssetId,
      overview: value.overview,
      sectionsJson: JSON.stringify(value.sections),
      sortOrder: value.sortOrder,
      isActive: value.isActive,
    });
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'portfolio.created',
      resourceType: 'portfolio_case',
      resourceId: id,
      after: { isActive: value.isActive, sortOrder: value.sortOrder },
      auditContext: input.auditContext,
    });
    return adminCase(await getCaseOrThrow(tx, id));
  });
}

export async function updatePortfolio(input: {
  caseId: string;
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parsePortfolioPatch(input.value) as Record<string, unknown>;
  return db().transaction(async (tx: any) => {
    const before = await getCaseOrThrow(tx, input.caseId);
    const next = {
      coverImageAssetId:
        value.coverImageAssetId !== undefined
          ? value.coverImageAssetId
          : before.coverImageAssetId,
      videoAssetId:
        value.videoAssetId !== undefined
          ? value.videoAssetId
          : before.videoAssetId,
    };
    await validateAssetReferences(tx, next);
    const set: Record<string, unknown> = {};
    if (value.category !== undefined) set.category = value.category;
    if (value.classification !== undefined)
      set.classification = value.classification;
    if (value.title !== undefined) set.title = value.title;
    if (value.client !== undefined) set.client = value.client;
    if (value.completedMonth !== undefined)
      set.completedMonth = value.completedMonth;
    if (value.lead !== undefined) set.lead = value.lead;
    if (value.coverImageAssetId !== undefined)
      set.coverImageAssetId = value.coverImageAssetId;
    if (value.videoAssetId !== undefined) set.videoAssetId = value.videoAssetId;
    if (value.overview !== undefined) set.overview = value.overview;
    if (value.sections !== undefined)
      set.sectionsJson = JSON.stringify(value.sections);
    if (value.sortOrder !== undefined) set.sortOrder = value.sortOrder;
    if (value.isActive !== undefined) set.isActive = value.isActive;

    if (Object.keys(set).length > 0) {
      await tx
        .update(portfolioCase)
        .set(set)
        .where(eq(portfolioCase.id, input.caseId));
      await writeAuditLogInTransaction(tx, {
        actorId: input.actorId,
        action: 'portfolio.updated',
        resourceType: 'portfolio_case',
        resourceId: input.caseId,
        before: { isActive: before.isActive, sortOrder: before.sortOrder },
        after: {
          isActive: set.isActive ?? before.isActive,
          sortOrder: set.sortOrder ?? before.sortOrder,
        },
        auditContext: input.auditContext,
      });
    }
    return adminCase(await getCaseOrThrow(tx, input.caseId));
  });
}

export async function deletePortfolio(input: {
  caseId: string;
  actorId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const before = await getCaseOrThrow(tx, input.caseId, true);
    if (before.deletedAt) return adminCase(before);
    const [reference] = await tx
      .select({ id: teamMemberPortfolioCase.id })
      .from(teamMemberPortfolioCase)
      .where(eq(teamMemberPortfolioCase.caseId, input.caseId))
      .limit(1);
    if (reference) {
      throw portfolioError('RESOURCE_IN_USE', '案例仍被团队成员引用');
    }
    await tx
      .update(portfolioCase)
      .set({ deletedAt: new Date(), isActive: false })
      .where(eq(portfolioCase.id, input.caseId));
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'portfolio.deleted',
      resourceType: 'portfolio_case',
      resourceId: input.caseId,
      before: { isActive: before.isActive, deletedAt: null },
      after: { isActive: false, deletedAt: 'set' },
      auditContext: input.auditContext,
    });
    return adminCase(await getCaseOrThrow(tx, input.caseId, true));
  });
}

export async function listPublicPortfolio(input: {
  page: number;
  pageSize: number;
  category?: string;
}) {
  const category = parseCategory(input.category || null);
  return db().transaction(async (tx: any) => {
    const conditions = [
      eq(portfolioCase.isActive, true),
      isNull(portfolioCase.deletedAt),
    ];
    if (category) conditions.push(eq(portfolioCase.category, category));
    const where = and(...conditions);
    const [total] = await tx
      .select({ count: count() })
      .from(portfolioCase)
      .where(where);
    const rows = await tx
      .select()
      .from(portfolioCase)
      .where(where)
      .orderBy(asc(portfolioCase.sortOrder), asc(portfolioCase.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    const images = await publicImageMap(
      tx,
      rows.map((row: any) => row.coverImageAssetId)
    );
    return {
      items: rows.map((row: any) =>
        toPublicCaseSummary({
          ...row,
          coverImage: row.coverImageAssetId
            ? images.get(row.coverImageAssetId) || null
            : null,
        })
      ),
      total: Number(total?.count || 0),
    };
  });
}

export async function getPublicPortfolio(caseId: string) {
  return db().transaction(async (tx: any) => {
    const [row] = await tx
      .select()
      .from(portfolioCase)
      .where(activeWhere(caseId))
      .limit(1);
    if (!row) throw portfolioError('NOT_FOUND', '案例不存在');
    const [video] = row.videoAssetId
      ? await tx
          .select({
            id: mediaAsset.id,
            sourceKey: mediaAsset.sourceKey,
            manifestKey: mediaAsset.manifestKey,
          })
          .from(mediaAsset)
          .where(
            and(
              eq(mediaAsset.id, row.videoAssetId),
              eq(mediaAsset.kind, 'video'),
              eq(mediaAsset.bucketClass, 'private-business'),
              eq(mediaAsset.status, 'ready'),
              isNull(mediaAsset.deletedAt)
            )
          )
          .limit(1)
      : [];
    const images = await publicImageMap(tx, [row.coverImageAssetId]);
    return toPublicCaseDetail({
      ...row,
      coverImage: row.coverImageAssetId
        ? images.get(row.coverImageAssetId) || null
        : null,
      hasVideo: Boolean(
        video && isManagedHlsAssetKeySet({ assetId: video.id, ...video })
      ),
    });
  });
}
