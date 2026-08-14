/**
 * media-access-batch-and-rate-limit-v1 §2.1 / §4 契约测试（静态源码断言，防回归）。
 * 覆盖：批量端点路由契约、media[]/attachments[] 可见性枚举与过滤、
 * 附件双 URL、清理脚本（7 天边界/分批/fail-open）、迁移 0020 索引存在性。
 */
import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

async function exists(path) {
  await access(new URL(path, root));
}

async function read(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('批量端点路由存在且为 POST，返回 no-store 并复用单端点错误映射', async () => {
  const file = 'src/routes/api/me/assignments/$assignmentId/media-access.ts';
  await exists(file);
  const source = await read(file);
  assert.match(
    source,
    /createFileRoute\(\s*'\/api\/me\/assignments\/\$assignmentId\/media-access'/
  );
  assert.match(source, /handlers: \{ POST \}/);
  assert.match(source, /requireActiveSessionUser/);
  assert.match(source, /requireSafeMutationOrigin/);
  assert.match(source, /Cache-Control': 'no-store'/);
  assert.match(source, /assignmentErrorResponse\(error\)/);
  assert.match(source, /assertLearnerAssignmentMediaScope/);
  assert.match(source, /issueLearnerAssignmentMediaBatch/);
});

test('批量端点限流独立 key assignment-media-batch 300/h（不共享 attachment-access）', async () => {
  const source = await read(
    'src/routes/api/me/assignments/$assignmentId/media-access.ts'
  );
  assert.match(source, /key: `assignment-media-batch:\$\{current\.user\.id\}`/);
  assert.match(source, /limit: 300/);
  assert.match(source, /windowMs: 60 \* 60 \* 1000/);
  assert.match(source, /respErr\('RATE_LIMITED'/);
  const attachmentRoutes = await Promise.all([
    read(
      'src/routes/api/me/assignment-version-attachments/$attachmentId/access.ts'
    ),
    read(
      'src/routes/api/me/assignments/$assignmentId/media/$assetId/access.ts'
    ),
    read(
      'src/routes/api/me/submission-attachments/$attachmentId/download-token.ts'
    ),
  ]);
  for (const route of attachmentRoutes) {
    assert.match(route, /key: `attachment-access:\$\{current\.user\.id\}`/);
    assert.match(
      route,
      /Number\(envConfigs\.assignment_media_access_rate_limit\) \|\| 300/
    );
  }
});

test('media[] = 已发布版本引用 ∪ 本人提交引用，按 assetId 去重', async () => {
  const source = await read('src/modules/media/assignment-access.ts');
  // 已发布版本引用：assignmentVersionAttachment 按 versionId 枚举。
  assert.match(source, /assignmentVersionAttachment/);
  assert.match(
    source,
    /eq\(assignmentVersionAttachment\.assignmentVersionId, input\.versionId\)/
  );
  // 本人提交引用：submissionAttachment join submission，限定本人。
  assert.match(source, /submissionAttachment/);
  assert.match(source, /eq\(submission\.assignmentId, input\.assignmentId\)/);
  assert.match(source, /eq\(submission\.userId, input\.userId\)/);
  // 去重：seen Set 按首次出现顺序收集。
  assert.match(source, /const seen = new Set<string>\(\)/);
  assert.match(source, /!seen\.has\(ref\.assetId\)/);
});

test('media[] 过滤 ready / 未删除 / private-business，且按 assetId 返回统一字段', async () => {
  const source = await read('src/modules/media/assignment-access.ts');
  assert.match(source, /eq\(mediaAsset\.status, 'ready'\)/);
  assert.match(source, /isNull\(mediaAsset\.deletedAt\)/);
  assert.match(source, /eq\(mediaAsset\.bucketClass, 'private-business'\)/);
  // 批量内不按 ownerUserId 放行（孤儿资产不进批量，spec §2.1-1）。
  assert.doesNotMatch(
    source,
    /inArray\(mediaAsset\.id, boundedAssetIds\)[\s\S]{0,400}ownerUserId/,
    '批量 media 过滤不得包含 ownerUserId 放行分支'
  );
  for (const field of [
    'inlineUrl',
    'downloadUrl',
    'expiresAt',
    'mimeType',
    'kind',
  ]) {
    assert.match(source, new RegExp(field));
  }
  // 响应项 id = assetId，并带 kind 三值（image|video|attachment）。
  assert.match(source, /id: assetId/);
  assert.match(source, /ASSIGNMENT_MEDIA_BATCH_MAX_ITEMS = 500/);
  assert.match(
    source,
    /\.filter\(\(assetId\) => assetsById\.has\(assetId\)\)\n\s*\.slice\(0, ASSIGNMENT_MEDIA_BATCH_MAX_ITEMS\)/,
    '应先按 ready/deleted/bucket 过滤出有效资产、再截断（审核 P2-1）'
  );
  // attachments[] 复用附件可见性判定。
  assert.match(source, /listLearnerAssignmentAttachmentsForBatch/);
});

test('附件签发返回 inlineUrl + downloadUrl 双 URL（同 TTL）并保留 type 兼容字段', async () => {
  const source = await read('src/modules/media/download-service.ts');
  assert.match(source, /inlineUrl/);
  assert.match(source, /downloadUrl/);
  assert.match(
    source,
    /responseContentDisposition: contentDisposition\(filename\)/
  );
  assert.match(source, /Promise\.all\(\[/);
  assert.match(source, /ATTACHMENT_DOWNLOAD_TTL_SECONDS/);
  assert.match(source, /type: context\.attachment\.type/);
  assert.match(source, /kind: context\.asset\.kind/);
  assert.match(source, /mimeType: context\.asset\.mimeType/);
});

test('批量 attachments[] 可见性：当前可见 / 本人历史提交 / 章节解锁，不可见跳过', async () => {
  const source = await read('src/modules/media/download-service.ts');
  assert.match(source, /listLearnerAssignmentAttachmentsForBatch/);
  assert.match(source, /hasOwnHistoricalSubmission/);
  assert.match(source, /isCourseChapterUnlocked/);
  assert.match(source, /chapterUnlockDay/);
  assert.match(
    source,
    /if \(!currentAllowed && !hasOwnHistoricalSubmission\) return false/
  );
  // 批量内章节未解锁不抛 LESSON_LOCKED，而是跳过该项。
  assert.doesNotMatch(
    source,
    /listLearnerAssignmentAttachmentsForBatch[\s\S]{0,80}LESSON_LOCKED/,
    '批量附件枚举不得抛出 LESSON_LOCKED'
  );
  // 与单端点对齐：free 课程不做章节解锁检查（审核 P1-1 回归守卫）。
  assert.match(
    source,
    /accessPolicy === 'restricted' &&\n\s*hasActiveAccess/,
    '批量章节解锁检查只对 restricted 有效资格生效'
  );
  // 与单端点共用判定：单端点仍抛 COURSE_ACCESS_REQUIRED / LESSON_LOCKED。
  assert.match(source, /downloadError\('COURSE_ACCESS_REQUIRED'/);
  assert.match(source, /downloadError\('LESSON_LOCKED'/);
});

test('清理脚本：7 天窗口、ctid 分批 ≤10000 循环、fail-open', async () => {
  const file = 'scripts/cleanup-rate-limit-events.mjs';
  await exists(file);
  const source = await read(file);
  assert.match(source, /CLEANUP_RETENTION_DAYS = 7/);
  assert.match(source, /created_at < now\(\) - interval '7 days'/);
  assert.match(source, /ctid IN \(/);
  assert.match(source, /LIMIT \$\{batchSize\}/);
  assert.match(source, /DEFAULT_BATCH_SIZE = 10_000/);
  assert.match(source, /batchSize must be an integer in \[1/);
  assert.match(source, /if \(count < batchSize\) break/);
  assert.match(source, /rate_limit_event_cleanup_failed/);
  assert.match(source, /fail-open/);
});

test('迁移 0020：rate_limit_event created_at 索引 + journal 登记', async () => {
  const migrationFiles = (await readdir(new URL('drizzle', root))).filter(
    (file) => /^0020_.+\.sql$/.test(file)
  );
  assert.equal(migrationFiles.length, 1, '应恰好存在一个 0020 迁移文件');
  const sql = await read(`drizzle/${migrationFiles[0]}`);
  assert.match(
    sql,
    /CREATE INDEX "idx_rate_limit_event_created" ON "rate_limit_event" USING btree \("created_at"\)/
  );
  const journal = JSON.parse(await read('drizzle/meta/_journal.json'));
  const entry = journal.entries.find((item) => item.idx === 20);
  assert.ok(entry, '_journal.json 应登记 0020 迁移');
  assert.equal(entry.tag, migrationFiles[0].replace(/\.sql$/, ''));
  const schema = await read('src/config/db/schema.postgres.ts');
  assert.match(
    schema,
    /index\('idx_rate_limit_event_created'\)\.on\(table\.createdAt\)/
  );
});

test('hls-player 播放 token 缓存：data-first、manifestUrl 不变不重建、staleTime 守卫', async () => {
  const source = await read('src/components/learner/hls-player.tsx');
  assert.match(source, /queryKey: \['learner-playback-token', lessonId\]/);
  assert.match(
    source,
    /setQueryData\(\['learner-playback-token', lessonId\], next\)/
  );
  assert.match(source, /Number\.isFinite\(expires\)/);
  assert.match(
    source,
    /current && current\.manifestUrl === playbackQuery\.data\.manifestUrl/
  );
  // data-first：已有 token 时后台 refetch 失败不得盖错误态（审核 P1-2）。
  assert.match(source, /if \(playbackQuery\.data\) \{/);
});

test('作业页批量失败/429 有可见重试条（spec §2.1-2，审核 P2-3）', async () => {
  const source = await read('src/components/learner/assignment-workspace.tsx');
  assert.match(source, /mediaBatch\.query\.isError/);
  assert.match(source, /code === 'RATE_LIMITED'/);
  assert.match(source, /mediaBatch\.query\.refetch\(\)/);
  assert.match(
    source,
    /invalidateQueries\(\{\n\s*queryKey: \['assignment-media-access', assignmentId\]/
  );
});

test('批量端点不改变 public playback（60）与作业提交（10）阈值', async () => {
  const [publicPlayback, submission] = await Promise.all([
    read('src/routes/api/public/portfolio/$caseId/playback-token.ts'),
    read('src/routes/api/me/assignments/$assignmentId/submissions.ts'),
  ]);
  assert.match(publicPlayback, /limit: 60/);
  assert.match(submission, /limit: 10/);
});
