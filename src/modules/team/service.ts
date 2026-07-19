import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  portfolioCase,
  teamMember,
  teamMemberPortfolioCase,
} from '@/config/db/schema';
import {
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import {
  assertPublicImageAsset,
  publicImageMap,
} from '@/modules/public-content/media';
import {
  assertUniqueIds,
  parseBooleanFilter,
  parseExperienceItems,
  parseTeamCreate,
  parseTeamPatch,
} from '@/modules/public-content/policy';
import { getUuid } from '@/lib/hash';

import { toPublicMemberSummary } from './public-policy';

type TeamError = Error & { code: string };

function teamError(code: string, message: string): TeamError {
  const error = new Error(message) as TeamError;
  error.code = code;
  return error;
}

function adminMember(row: any, portfolioCaseIds: string[]) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    location: row.location,
    experience: row.experience,
    education: row.education,
    honors: row.honors,
    bio: row.bio,
    experienceItems: parseExperienceItems(row.experienceItemsJson),
    portraitImageAssetId: row.portraitImageAssetId,
    portfolioCaseIds,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

async function getMemberOrThrow(
  tx: any,
  memberId: string,
  includeDeleted = false
) {
  const [row] = await tx
    .select()
    .from(teamMember)
    .where(
      includeDeleted
        ? eq(teamMember.id, memberId)
        : and(eq(teamMember.id, memberId), isNull(teamMember.deletedAt))
    )
    .limit(1);
  if (!row) throw teamError('NOT_FOUND', '团队成员不存在');
  return row;
}

async function getPortfolioCaseIds(tx: any, memberId: string) {
  const rows = await tx
    .select({ caseId: teamMemberPortfolioCase.caseId })
    .from(teamMemberPortfolioCase)
    .where(eq(teamMemberPortfolioCase.memberId, memberId))
    .orderBy(
      asc(teamMemberPortfolioCase.sortOrder),
      asc(teamMemberPortfolioCase.caseId)
    );
  return rows.map((row: { caseId: string }) => row.caseId);
}

async function validatePortfolioCaseIds(tx: any, ids: string[]) {
  assertUniqueIds(ids, 'TEAM_MEMBER_INVALID');
  if (ids.length === 0) return;
  const rows = await tx
    .select({ id: portfolioCase.id })
    .from(portfolioCase)
    .where(
      and(inArray(portfolioCase.id, ids), isNull(portfolioCase.deletedAt))
    );
  if (rows.length !== ids.length) {
    throw teamError('TEAM_MEMBER_INVALID', '关联案例不存在或已删除');
  }
}

async function replacePortfolioCases(tx: any, memberId: string, ids: string[]) {
  await tx
    .delete(teamMemberPortfolioCase)
    .where(eq(teamMemberPortfolioCase.memberId, memberId));
  if (ids.length === 0) return;
  await tx.insert(teamMemberPortfolioCase).values(
    ids.map((caseId, index) => ({
      id: getUuid(),
      memberId,
      caseId,
      sortOrder: index,
    }))
  );
}

export async function listAdminTeam(input: {
  page: number;
  pageSize: number;
  isActive?: boolean;
}) {
  return db().transaction(async (tx: any) => {
    const conditions = [isNull(teamMember.deletedAt)];
    if (input.isActive !== undefined)
      conditions.push(eq(teamMember.isActive, input.isActive));
    const where = and(...conditions);
    const [total] = await tx
      .select({ count: count() })
      .from(teamMember)
      .where(where);
    const rows = await tx
      .select()
      .from(teamMember)
      .where(where)
      .orderBy(asc(teamMember.sortOrder), asc(teamMember.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    const ids = rows.map((row: any) => row.id);
    const links = ids.length
      ? await tx
          .select({
            memberId: teamMemberPortfolioCase.memberId,
            caseId: teamMemberPortfolioCase.caseId,
          })
          .from(teamMemberPortfolioCase)
          .where(inArray(teamMemberPortfolioCase.memberId, ids))
          .orderBy(
            asc(teamMemberPortfolioCase.sortOrder),
            asc(teamMemberPortfolioCase.caseId)
          )
      : [];
    const cases = new Map<string, string[]>();
    for (const link of links)
      cases.set(link.memberId, [
        ...(cases.get(link.memberId) || []),
        link.caseId,
      ]);
    return {
      items: rows.map((row: any) => adminMember(row, cases.get(row.id) || [])),
      total: Number(total?.count || 0),
    };
  });
}

export async function getAdminTeam(memberId: string) {
  return db().transaction(async (tx: any) => {
    const row = await getMemberOrThrow(tx, memberId);
    return adminMember(row, await getPortfolioCaseIds(tx, memberId));
  });
}

export async function createTeam(input: {
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parseTeamCreate(input.value);
  return db().transaction(async (tx: any) => {
    await assertPublicImageAsset(tx, value.portraitImageAssetId);
    await validatePortfolioCaseIds(tx, value.portfolioCaseIds);
    const id = getUuid();
    await tx.insert(teamMember).values({
      id,
      name: value.name,
      role: value.role,
      location: value.location,
      experience: value.experience,
      education: value.education,
      honors: value.honors,
      bio: value.bio,
      experienceItemsJson: JSON.stringify(value.experienceItems),
      portraitImageAssetId: value.portraitImageAssetId,
      sortOrder: value.sortOrder,
      isActive: value.isActive,
    });
    await replacePortfolioCases(tx, id, value.portfolioCaseIds);
    await writeAuditLogInTransaction(tx, {
      actorId: input.actorId,
      action: 'team_member.created',
      resourceType: 'team_member',
      resourceId: id,
      after: { isActive: value.isActive, sortOrder: value.sortOrder },
      auditContext: input.auditContext,
    });
    return adminMember(await getMemberOrThrow(tx, id), value.portfolioCaseIds);
  });
}

export async function updateTeam(input: {
  memberId: string;
  actorId: string;
  value: unknown;
  auditContext?: AuditContext;
}) {
  const value = parseTeamPatch(input.value) as Record<string, unknown>;
  return db().transaction(async (tx: any) => {
    const before = await getMemberOrThrow(tx, input.memberId);
    const currentIds = await getPortfolioCaseIds(tx, input.memberId);
    const nextIds = (value.portfolioCaseIds ?? currentIds) as string[];
    await assertPublicImageAsset(
      tx,
      (value.portraitImageAssetId !== undefined
        ? value.portraitImageAssetId
        : before.portraitImageAssetId) as string | null
    );
    await validatePortfolioCaseIds(tx, nextIds);
    const set: Record<string, unknown> = {};
    for (const [key, column] of [
      ['name', 'name'],
      ['role', 'role'],
      ['location', 'location'],
      ['experience', 'experience'],
      ['education', 'education'],
      ['honors', 'honors'],
      ['bio', 'bio'],
      ['portraitImageAssetId', 'portraitImageAssetId'],
      ['sortOrder', 'sortOrder'],
      ['isActive', 'isActive'],
    ] as const) {
      if (value[key] !== undefined) set[column] = value[key];
    }
    if (value.experienceItems !== undefined) {
      set.experienceItemsJson = JSON.stringify(value.experienceItems);
    }
    if (Object.keys(set).length > 0) {
      await tx
        .update(teamMember)
        .set(set)
        .where(eq(teamMember.id, input.memberId));
    }
    if (value.portfolioCaseIds !== undefined)
      await replacePortfolioCases(tx, input.memberId, nextIds);
    if (Object.keys(set).length > 0 || value.portfolioCaseIds !== undefined) {
      await writeAuditLogInTransaction(tx, {
        actorId: input.actorId,
        action: 'team_member.updated',
        resourceType: 'team_member',
        resourceId: input.memberId,
        before: { isActive: before.isActive, sortOrder: before.sortOrder },
        after: {
          isActive: set.isActive ?? before.isActive,
          sortOrder: set.sortOrder ?? before.sortOrder,
        },
        auditContext: input.auditContext,
      });
    }
    return adminMember(await getMemberOrThrow(tx, input.memberId), nextIds);
  });
}

export async function deleteTeam(input: {
  memberId: string;
  actorId: string;
  auditContext?: AuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const before = await getMemberOrThrow(tx, input.memberId, true);
    if (before.deletedAt)
      return adminMember(before, await getPortfolioCaseIds(tx, input.memberId));
    const links = await getPortfolioCaseIds(tx, input.memberId);
    if (links.length > 0)
      throw teamError('RESOURCE_IN_USE', '团队成员仍关联公开案例');
    await tx
      .update(teamMember)
      .set({ deletedAt: new Date(), isActive: false })
      .where(eq(teamMember.id, input.memberId));
    await writeAuditLogLog(tx, input, before);
    return adminMember(await getMemberOrThrow(tx, input.memberId, true), []);
  });
}

async function writeAuditLogLog(
  tx: any,
  input: { memberId: string; actorId: string; auditContext?: AuditContext },
  before: any
) {
  await writeAuditLogInTransaction(tx, {
    actorId: input.actorId,
    action: 'team_member.deleted',
    resourceType: 'team_member',
    resourceId: input.memberId,
    before: { isActive: before.isActive, deletedAt: null },
    after: { isActive: false, deletedAt: 'set' },
    auditContext: input.auditContext,
  });
}

export async function listPublicTeam(input: {
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const where = and(
      eq(teamMember.isActive, true),
      isNull(teamMember.deletedAt)
    );
    const [total] = await tx
      .select({ count: count() })
      .from(teamMember)
      .where(where);
    const rows = await tx
      .select()
      .from(teamMember)
      .where(where)
      .orderBy(asc(teamMember.sortOrder), asc(teamMember.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    const memberIds = rows.map((row: any) => row.id);
    const links = memberIds.length
      ? await tx
          .select({
            memberId: teamMemberPortfolioCase.memberId,
            caseId: teamMemberPortfolioCase.caseId,
            sortOrder: teamMemberPortfolioCase.sortOrder,
          })
          .from(teamMemberPortfolioCase)
          .innerJoin(
            portfolioCase,
            and(
              eq(portfolioCase.id, teamMemberPortfolioCase.caseId),
              eq(portfolioCase.isActive, true),
              isNull(portfolioCase.deletedAt)
            )
          )
          .where(inArray(teamMemberPortfolioCase.memberId, memberIds))
          .orderBy(
            asc(teamMemberPortfolioCase.sortOrder),
            asc(teamMemberPortfolioCase.caseId)
          )
      : [];
    const caseIds = [...new Set(links.map((link: any) => link.caseId))];
    const caseRows = caseIds.length
      ? await tx
          .select({
            id: portfolioCase.id,
            title: portfolioCase.title,
            category: portfolioCase.category,
            coverImageAssetId: portfolioCase.coverImageAssetId,
            sortOrder: teamMemberPortfolioCase.sortOrder,
          })
          .from(teamMemberPortfolioCase)
          .innerJoin(
            portfolioCase,
            and(
              eq(portfolioCase.id, teamMemberPortfolioCase.caseId),
              eq(portfolioCase.isActive, true),
              isNull(portfolioCase.deletedAt)
            )
          )
          .where(inArray(teamMemberPortfolioCase.memberId, memberIds))
      : [];
    const caseMap = new Map<string, any>();
    for (const row of caseRows) caseMap.set(row.id, row);
    const images = await publicImageMap(tx, [
      ...rows.map((row: any) => row.portraitImageAssetId),
      ...caseRows.map((row: any) => row.coverImageAssetId),
    ]);
    return {
      items: rows.map((row: any) => {
        const memberCases = links
          .filter((link: any) => link.memberId === row.id)
          .map((link: any) => caseMap.get(link.caseId))
          .filter(Boolean);
        return toPublicMemberSummary(
          {
            ...row,
            portraitImage: row.portraitImageAssetId
              ? images.get(row.portraitImageAssetId) || null
              : null,
          },
          memberCases.map((item: any) => ({
            ...item,
            coverImage: item.coverImageAssetId
              ? images.get(item.coverImageAssetId) || null
              : null,
          }))
        );
      }),
      total: Number(total?.count || 0),
    };
  });
}
