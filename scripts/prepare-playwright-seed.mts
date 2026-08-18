/**
 * Playwright PostgreSQL seed: creates the teacher + learner accounts used by
 * the assignment full-flow spec. The admin account and admin/teacher roles are
 * created beforehand by `pnpm rbac:init --admin-email=... --admin-password=...`
 * (wired into the playwright.config.ts webServer command).
 *
 * Idempotent: users and role assignments are only created when missing.
 * Run via `tsx scripts/prepare-playwright-seed.mts` after `pnpm db:push`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { v4 as uuidv4 } from 'uuid';

import * as schema from '../src/config/db/schema';
import { E2E_EMAILS, E2E_PASSWORD } from './playwright-fixture.mjs';

/**
 * E2E ready video seeds: 建课绑定视频小节前置（见
 * docs/specs/admin-learner-video-progress-v1.md）。
 *
 * 每个种子同时满足：
 * - DB：kind=video、status=ready、bucketClass=private-business、
 *   durationSeconds 已知、未删除，且 sourceKey/manifestKey 通过
 *   `isManagedHlsAssetKeySet` 校验（media/source/<id>/original.<ext> +
 *   media/hls/<id>/index.m3u8）。
 * - 模拟 R2 对象：写入 `data/playwright-media-seed/<bucket>/<key>`，
 *   由 playwright-server.mjs 在清空 `data/playwright-media` 后拷贝过去，
 *   保证媒体就绪校验（readVerifiedHlsManifest）能读到 manifest/source。
 *
 * 幂等：DB 按固定 id 存在即跳过；对象文件每次重写相同内容。
 */
const READY_VIDEO_SEEDS = [
  {
    id: 'e2e-ready-video-001',
    title: 'E2E 就绪视频 A',
    durationSeconds: 100,
  },
  {
    id: 'e2e-ready-video-002',
    title: 'E2E 就绪视频 B',
    durationSeconds: 200,
  },
  {
    id: 'e2e-ready-video-003',
    title: 'E2E 就绪视频 C',
    durationSeconds: 300,
  },
];

const privateBucket = process.env.R2_PRIVATE_BUCKET || 'playwright-private';
const mediaSeedRoot = resolve(
  process.env.PLAYWRIGHT_MEDIA_SEED_ROOT || 'data/playwright-media-seed'
);

function videoObjectKeys(assetId: string) {
  return {
    sourceKey: `media/source/${assetId}/original.mp4`,
    manifestKey: `media/hls/${assetId}/index.m3u8`,
    segmentKeys: [
      `media/hls/${assetId}/segment-00001.ts`,
      `media/hls/${assetId}/segment-00002.ts`,
    ],
  };
}

async function writeSeedObject(key: string, content: string | Buffer) {
  const filePath = resolve(mediaSeedRoot, privateBucket, key);
  await mkdir(resolve(filePath, '..'), { recursive: true });
  await writeFile(filePath, content);
}

async function writeSeedVideoObjects(assetId: string) {
  const { sourceKey, manifestKey, segmentKeys } = videoObjectKeys(assetId);
  const manifest = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-TARGETDURATION:10',
    '#EXT-X-MEDIA-SEQUENCE:0',
    'segment-00001.ts',
    'segment-00002.ts',
    '#EXT-X-ENDLIST',
    '',
  ].join('\n');
  await writeSeedObject(sourceKey, Buffer.from('e2e-ready-video-source'));
  await writeSeedObject(manifestKey, manifest);
  for (const segmentKey of segmentKeys) {
    await writeSeedObject(segmentKey, Buffer.from('e2e-ready-video-segment'));
  }
}

async function main() {
  const url = process.env.DATABASE_URL || '';
  if (!url) {
    throw new Error(
      'DATABASE_URL is required for the Playwright PostgreSQL seed'
    );
  }
  const client = postgres(url);
  const database = drizzle({ client });

  const roles = await database
    .select({ id: schema.role.id, name: schema.role.name })
    .from(schema.role);
  const teacherRoleId = roles.find((role) => role.name === 'teacher')?.id;
  if (!teacherRoleId) {
    throw new Error(
      'teacher role not found; run `pnpm rbac:init` before this seed'
    );
  }

  const passwordHash = await hashPassword(E2E_PASSWORD);
  const now = new Date();

  for (const [label, email] of Object.entries(E2E_EMAILS)) {
    if (label === 'admin') continue; // created by rbac:init
    const [existing] = await database
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1);
    if (existing) {
      console.log(`  ok ${label}: ${email} (exists)`);
      continue;
    }
    const userId = uuidv4();
    await database.insert(schema.user).values({
      id: userId,
      name: label === 'teacher' ? 'E2E Teacher' : 'E2E Learner',
      email,
      emailVerified: true,
      isActive: true,
      image: null,
      utmSource: '',
      ip: '',
      locale: '',
      createdAt: now,
      updatedAt: now,
    });
    await database.insert(schema.account).values({
      id: uuidv4(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
      createdAt: now,
      updatedAt: now,
    });
    if (label === 'teacher') {
      await database.insert(schema.userRole).values({
        id: uuidv4(),
        userId,
        roleId: teacherRoleId,
        createdAt: now,
        updatedAt: now,
        expiresAt: null,
      });
    }
    console.log(`  + ${label}: ${email}`);
  }
  await mkdir(mediaSeedRoot, { recursive: true });
  for (const seed of READY_VIDEO_SEEDS) {
    const [existing] = await database
      .select({ id: schema.mediaAsset.id })
      .from(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, seed.id))
      .limit(1);
    if (existing) {
      console.log(`  ok video ${seed.id}: ${seed.title} (exists)`);
    } else {
      const { sourceKey, manifestKey } = videoObjectKeys(seed.id);
      await database.insert(schema.mediaAsset).values({
        id: seed.id,
        kind: 'video',
        bucketClass: 'private-business',
        title: seed.title,
        originalName: `${seed.title}.mp4`,
        mimeType: 'video/mp4',
        sourceKey,
        manifestKey,
        status: 'ready',
        durationSeconds: seed.durationSeconds,
        sizeBytes: 1024,
        createdAt: now,
        updatedAt: now,
      });
      console.log(`  + video ${seed.id}: ${seed.title}`);
    }
    await writeSeedVideoObjects(seed.id);
  }
  console.log('Playwright auth seed ready.');
  await client.end();
}

main().catch((error) => {
  console.error('Playwright auth seed failed:', error);
  process.exit(1);
});
