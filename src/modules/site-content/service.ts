import { and, asc, desc, eq } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  auditLog,
  siteContentDocument,
  siteContentVersion,
} from '@/config/db/schema';
import { getUuid } from '@/lib/hash';

import {
  assertSiteContentKey,
  defaultSiteContent,
  parseSiteContentForKey,
  parseStoredSiteContentForKey,
  type SiteContentKey,
} from './policy';
import { toPublicSiteContent } from './public-policy';

type SiteContentError = Error & { code: string };

export type SiteContentAuditContext = {
  ip?: string | null;
  userAgent?: string | null;
};

function siteContentError(code: string, message: string): SiteContentError {
  const error = new Error(message) as SiteContentError;
  error.code = code;
  return error;
}

function serializeContent(key: SiteContentKey, value: unknown) {
  const content = parseSiteContentForKey(key, value);
  return { content, json: JSON.stringify(content) };
}

function parseExpectedVersion(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw siteContentError('VALIDATION_ERROR', 'version 必须是非负整数');
  }
  return value;
}

async function getOrCreateDocument(tx: any, key: SiteContentKey) {
  const [existing] = await tx
    .select()
    .from(siteContentDocument)
    .where(eq(siteContentDocument.key, key))
    .limit(1);
  if (existing) return existing;

  const id = getUuid();
  await tx.insert(siteContentDocument).values({
    id,
    key,
    draftJson: JSON.stringify(defaultSiteContent(key)),
    schemaVersion: 1,
    version: 0,
    publishedVersion: null,
    updatedBy: null,
    publishedAt: null,
  });
  const [created] = await tx
    .select()
    .from(siteContentDocument)
    .where(eq(siteContentDocument.id, id))
    .limit(1);
  if (!created) throw siteContentError('INTERNAL_ERROR', '站点内容初始化失败');
  return created;
}

async function getDocumentOrThrow(tx: any, key: SiteContentKey) {
  const [document] = await tx
    .select()
    .from(siteContentDocument)
    .where(eq(siteContentDocument.key, key))
    .limit(1);
  if (!document) throw siteContentError('NOT_FOUND', '站点内容不存在');
  return document;
}

function documentData(document: any, publishedContent: unknown = null) {
  return {
    key: document.key,
    draft: parseStoredSiteContentForKey(
      document.key,
      document.draftJson,
      document.schemaVersion
    ),
    schemaVersion: document.schemaVersion,
    version: document.version,
    publishedVersion: document.publishedVersion,
    publishedAt: document.publishedAt,
    published: publishedContent,
    updatedBy: document.updatedBy,
    updatedAt: document.updatedAt,
  };
}

async function getPublishedContent(tx: any, document: any) {
  if (document.publishedVersion === null) return null;
  const [version] = await tx
    .select()
    .from(siteContentVersion)
    .where(
      and(
        eq(siteContentVersion.documentId, document.id),
        eq(siteContentVersion.version, document.publishedVersion)
      )
    )
    .limit(1);
  return version
    ? parseStoredSiteContentForKey(
        document.key,
        version.contentJson,
        document.schemaVersion
      )
    : null;
}

async function writeAudit(
  tx: any,
  input: {
    actorId: string;
    action: string;
    resourceId: string;
    before: unknown;
    after: unknown;
    context?: SiteContentAuditContext;
  }
) {
  await tx.insert(auditLog).values({
    id: getUuid(),
    actorId: input.actorId,
    action: input.action,
    resourceType: 'site_content',
    resourceId: input.resourceId,
    beforeJson: JSON.stringify(input.before),
    afterJson: JSON.stringify(input.after),
    ip: input.context?.ip || null,
    userAgent: input.context?.userAgent || null,
  });
}

export async function getSiteContent(key: string) {
  assertSiteContentKey(key);
  const contentKey = key;
  return db().transaction(async (tx: any) => {
    const document = await getOrCreateDocument(tx, contentKey);
    const published = await getPublishedContent(tx, document);
    return documentData(document, published);
  });
}

export async function getSiteContentPreview(key: string) {
  return getSiteContent(key);
}

export async function updateSiteContentDraft(input: {
  key: string;
  version: unknown;
  content: unknown;
  actorId: string;
  auditContext?: SiteContentAuditContext;
}) {
  assertSiteContentKey(input.key);
  const contentKey = input.key;
  const expectedVersion = parseExpectedVersion(input.version);
  const { content, json } = serializeContent(contentKey, input.content);

  return db().transaction(async (tx: any) => {
    const document = await getOrCreateDocument(tx, contentKey);
    if (document.version !== expectedVersion) {
      throw siteContentError(
        'VERSION_CONFLICT',
        '站点内容版本已变化，请刷新后重试'
      );
    }

    const nextVersion = expectedVersion + 1;
    const [updated] = await tx
      .update(siteContentDocument)
      .set({
        draftJson: json,
        version: nextVersion,
        updatedBy: input.actorId,
      })
      .where(
        and(
          eq(siteContentDocument.id, document.id),
          eq(siteContentDocument.version, expectedVersion)
        )
      )
      .returning();
    if (!updated) {
      throw siteContentError(
        'VERSION_CONFLICT',
        '站点内容版本已变化，请刷新后重试'
      );
    }

    await writeAudit(tx, {
      actorId: input.actorId,
      action: 'site_content.draft_update',
      resourceId: document.id,
      before: {
        version: document.version,
        draft: parseStoredSiteContentForKey(
          document.key,
          document.draftJson,
          document.schemaVersion
        ),
      },
      after: { version: nextVersion, draft: content },
      context: input.auditContext,
    });
    const published = await getPublishedContent(tx, updated);
    return documentData(updated, published);
  });
}

export async function publishSiteContent(input: {
  key: string;
  version: unknown;
  actorId: string;
  auditContext?: SiteContentAuditContext;
}) {
  assertSiteContentKey(input.key);
  const contentKey = input.key;
  const expectedVersion = parseExpectedVersion(input.version);

  return db().transaction(async (tx: any) => {
    const document = await getOrCreateDocument(tx, contentKey);
    if (document.version !== expectedVersion) {
      throw siteContentError(
        'VERSION_CONFLICT',
        '站点内容版本已变化，请刷新后重试'
      );
    }
    const content = parseStoredSiteContentForKey(
      document.key,
      document.draftJson,
      document.schemaVersion
    );
    const nextVersion = expectedVersion + 1;
    const publishedAt = new Date();
    const [updated] = await tx
      .update(siteContentDocument)
      .set({
        version: nextVersion,
        publishedVersion: nextVersion,
        updatedBy: input.actorId,
        publishedAt,
      })
      .where(
        and(
          eq(siteContentDocument.id, document.id),
          eq(siteContentDocument.version, expectedVersion)
        )
      )
      .returning();
    if (!updated) {
      throw siteContentError(
        'VERSION_CONFLICT',
        '站点内容版本已变化，请刷新后重试'
      );
    }

    await tx.insert(siteContentVersion).values({
      id: getUuid(),
      documentId: document.id,
      version: nextVersion,
      contentJson: JSON.stringify(content),
      publishedBy: input.actorId,
      publishedAt,
      sourceVersionId: null,
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: 'site_content.publish',
      resourceId: document.id,
      before: {
        version: document.version,
        publishedVersion: document.publishedVersion,
      },
      after: { version: nextVersion, publishedVersion: nextVersion, content },
      context: input.auditContext,
    });
    return documentData(updated, content);
  });
}

export async function listSiteContentVersions(key: string) {
  assertSiteContentKey(key);
  const contentKey = key;
  return db().transaction(async (tx: any) => {
    const document = await getDocumentOrThrow(tx, contentKey);
    const versions = await tx
      .select()
      .from(siteContentVersion)
      .where(eq(siteContentVersion.documentId, document.id))
      .orderBy(desc(siteContentVersion.version), asc(siteContentVersion.id));
    return versions.map((version: any) => ({
      id: version.id,
      version: version.version,
      content: parseStoredSiteContentForKey(
        key,
        version.contentJson,
        document.schemaVersion
      ),
      publishedBy: version.publishedBy,
      publishedAt: version.publishedAt,
      sourceVersionId: version.sourceVersionId,
    }));
  });
}

export async function rollbackSiteContent(input: {
  key: string;
  version: unknown;
  sourceVersion: unknown;
  actorId: string;
  auditContext?: SiteContentAuditContext;
}) {
  assertSiteContentKey(input.key);
  const contentKey = input.key;
  const expectedVersion = parseExpectedVersion(input.version);
  const sourceVersion = parseExpectedVersion(input.sourceVersion);

  return db().transaction(async (tx: any) => {
    const document = await getDocumentOrThrow(tx, contentKey);
    if (document.version !== expectedVersion) {
      throw siteContentError(
        'VERSION_CONFLICT',
        '站点内容版本已变化，请刷新后重试'
      );
    }
    const [source] = await tx
      .select()
      .from(siteContentVersion)
      .where(
        and(
          eq(siteContentVersion.documentId, document.id),
          eq(siteContentVersion.version, sourceVersion)
        )
      )
      .limit(1);
    if (!source) throw siteContentError('NOT_FOUND', '目标发布版本不存在');

    const content = parseStoredSiteContentForKey(
      document.key,
      source.contentJson,
      document.schemaVersion
    );
    const nextVersion = expectedVersion + 1;
    const publishedAt = new Date();
    const [updated] = await tx
      .update(siteContentDocument)
      .set({
        draftJson: source.contentJson,
        version: nextVersion,
        publishedVersion: nextVersion,
        updatedBy: input.actorId,
        publishedAt,
      })
      .where(
        and(
          eq(siteContentDocument.id, document.id),
          eq(siteContentDocument.version, expectedVersion)
        )
      )
      .returning();
    if (!updated) {
      throw siteContentError(
        'VERSION_CONFLICT',
        '站点内容版本已变化，请刷新后重试'
      );
    }

    await tx.insert(siteContentVersion).values({
      id: getUuid(),
      documentId: document.id,
      version: nextVersion,
      contentJson: source.contentJson,
      publishedBy: input.actorId,
      publishedAt,
      sourceVersionId: source.id,
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: 'site_content.rollback',
      resourceId: document.id,
      before: {
        version: document.version,
        publishedVersion: document.publishedVersion,
      },
      after: {
        version: nextVersion,
        publishedVersion: nextVersion,
        sourceVersion,
        content,
      },
      context: input.auditContext,
    });
    return documentData(updated, content);
  });
}

export async function getPublicSiteContent(key: string) {
  assertSiteContentKey(key);
  return db().transaction(async (tx: any) => {
    const document = await getDocumentOrThrow(tx, key);
    if (document.publishedVersion === null) {
      throw siteContentError('NOT_FOUND', '站点内容尚未发布');
    }
    const [version] = await tx
      .select()
      .from(siteContentVersion)
      .where(
        and(
          eq(siteContentVersion.documentId, document.id),
          eq(siteContentVersion.version, document.publishedVersion)
        )
      )
      .limit(1);
    if (!version) throw siteContentError('NOT_FOUND', '站点内容尚未发布');
    return {
      key: document.key,
      schemaVersion: document.schemaVersion,
      version: version.version,
      publishedAt: version.publishedAt,
      content: await toPublicSiteContent(
        tx,
        parseStoredSiteContentForKey(
          key,
          version.contentJson,
          document.schemaVersion
        )
      ),
    };
  });
}
