import { and, asc, desc, eq, gt, isNull, or } from 'drizzle-orm';

import { ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import { post, role, user, userRole } from '@/config/db/schema';
import { PostStatus, PostType } from '@/modules/posts/service';
import { getUuid } from '@/lib/hash';

import { aiHotSlug, isHttpUrl, type AiHotFeedItem } from './feed';

/** 公开冻结契约：AI Hot 资讯摘要。 */
export interface AiHotPostContract {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  url: string;
}

type AiHotPostRow = {
  id: string;
  slug: string;
  title: string | null;
  description: string | null;
  createdAt: Date;
  categories: string | null;
};

export interface AiHotSyncResult {
  inserted: number;
  skipped: number;
}

/**
 * 取首个系统 admin 账号作为写入者（post.user_id NOT NULL），
 * 不硬编码 uuid；找不到时明确报错，拒绝写入。
 */
async function getFirstAdminUserId(): Promise<string> {
  const [row] = await db()
    .select({ id: user.id })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .innerJoin(user, eq(userRole.userId, user.id))
    .where(
      and(
        eq(role.name, ROLES.ADMIN),
        eq(role.isSystem, true),
        eq(role.status, 'active'),
        eq(user.isActive, true),
        or(isNull(userRole.expiresAt), gt(userRole.expiresAt, new Date()))
      )
    )
    .orderBy(asc(user.createdAt), asc(user.id))
    .limit(1);
  if (!row) {
    throw new Error(
      '[ai-hot] 未找到可用的系统 admin 账号（post.user_id NOT NULL），无法写入'
    );
  }
  return row.id;
}

/**
 * 按 link 生成的 slug 判重：已存在则跳过，不重复插入。
 * 全部写入在单个事务内完成，任一条失败整体回滚，不影响已有数据。
 */
export async function syncAiHotPosts(
  items: AiHotFeedItem[]
): Promise<AiHotSyncResult> {
  if (items.length === 0) return { inserted: 0, skipped: 0 };

  const adminUserId = await getFirstAdminUserId();
  const now = new Date();
  let inserted = 0;
  let skipped = 0;

  await db().transaction(async (tx: any) => {
    for (const item of items) {
      if (!isHttpUrl(item.link)) {
        skipped += 1;
        continue;
      }
      const slug = aiHotSlug(item.link);
      const [existing] = await tx
        .select({ id: post.id })
        .from(post)
        .where(eq(post.slug, slug))
        .limit(1);
      if (existing) {
        skipped += 1;
        continue;
      }

      const publishedAt = item.publishedAt ? new Date(item.publishedAt) : now;
      await tx.insert(post).values({
        id: getUuid(),
        userId: adminUserId,
        slug,
        type: PostType.AI_HOT,
        title: item.title,
        description: item.description,
        image: item.image || '',
        content: item.content,
        // 复用闲置文本列 categories 存原文链接；仅 ai-hot 类型使用，避免新表/迁移。
        categories: item.link,
        authorName: 'AI HOT',
        status: PostStatus.PUBLISHED,
        createdAt: publishedAt,
        updatedAt: publishedAt,
      });
      inserted += 1;
    }
  });

  return { inserted, skipped };
}

function toAiHotPost(row: AiHotPostRow): AiHotPostContract {
  return {
    id: row.id,
    title: row.title || row.slug,
    description: row.description || '',
    publishedAt: new Date(row.createdAt).toISOString(),
    url: row.categories || '',
  };
}

/** 公开读取最新三条已发布 AI Hot 资讯；无数据返回空数组。 */
export async function getLatestAiHotPosts(): Promise<AiHotPostContract[]> {
  const rows = await db()
    .select({
      id: post.id,
      slug: post.slug,
      title: post.title,
      description: post.description,
      createdAt: post.createdAt,
      categories: post.categories,
    })
    .from(post)
    .where(
      and(eq(post.type, PostType.AI_HOT), eq(post.status, PostStatus.PUBLISHED))
    )
    .orderBy(desc(post.createdAt), desc(post.id))
    .limit(3);

  return rows.map(toAiHotPost);
}

/** 公开读取最新一条已发布 AI Hot 资讯；无数据或未发布返回 null。 */
export async function getLatestAiHotPost(): Promise<AiHotPostContract | null> {
  const [row] = await db()
    .select({
      id: post.id,
      slug: post.slug,
      title: post.title,
      description: post.description,
      createdAt: post.createdAt,
      categories: post.categories,
    })
    .from(post)
    .where(
      and(eq(post.type, PostType.AI_HOT), eq(post.status, PostStatus.PUBLISHED))
    )
    .orderBy(desc(post.createdAt), desc(post.id))
    .limit(1);
  if (!row) return null;

  return toAiHotPost(row);
}
