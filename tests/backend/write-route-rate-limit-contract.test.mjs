/**
 * 生产加固批次 B（B2/B5）：写接口共享限流契约测试（静态源码断言，防回归）。
 * 覆盖：作业提交 / 批改 / 播放 token / CSV 导出 / 学员附件授权 / 作业媒体批量签发。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const CASES = [
  {
    label: '作业提交',
    file: 'src/routes/api/me/assignments/$assignmentId/submissions.ts',
    key: 'assignment-submission',
    limit: 10,
  },
  {
    label: '批改队列（admin/grading）',
    file: 'src/routes/api/admin/grading.ts',
    key: 'grading',
    limit: 60,
  },
  {
    label: '批改写入（admin/reviews）',
    file: 'src/routes/api/admin/submissions/$submissionId/reviews.ts',
    key: 'grading',
    limit: 60,
  },
  {
    label: '播放 token（me）',
    file: 'src/routes/api/me/lessons/$lessonId/playback-token.ts',
    key: 'playback-token',
    limit: 300,
  },
  {
    label: '播放 token（admin）',
    file: 'src/routes/api/admin/media-assets/$assetId/playback-token.ts',
    key: 'playback-token',
    limit: 60,
  },
  {
    label: '播放 token（public portfolio，按 IP）',
    file: 'src/routes/api/public/portfolio/$caseId/playback-token.ts',
    key: 'playback-token:${ip}',
    limit: 60,
    ipKeyed: true,
  },
  {
    label: 'CSV 导出',
    file: 'src/routes/api/admin/exports/audit-logs[.]csv.ts',
    key: 'audit-export',
    limit: 10,
  },
  {
    label: '学员附件授权（assignment-version-attachments）',
    file: 'src/routes/api/me/assignment-version-attachments/$attachmentId/access.ts',
    key: 'attachment-access',
    limit: 300,
    limitPattern:
      /limit: Number\(envConfigs\.assignment_media_access_rate_limit\) \|\| 300/,
  },
  {
    label: '学员附件授权（assignment media）',
    file: 'src/routes/api/me/assignments/$assignmentId/media/$assetId/access.ts',
    key: 'attachment-access',
    limit: 300,
    limitPattern:
      /limit: Number\(envConfigs\.assignment_media_access_rate_limit\) \|\| 300/,
  },
  {
    label: '学员附件授权（submission attachments）',
    file: 'src/routes/api/me/submission-attachments/$attachmentId/download-token.ts',
    key: 'attachment-access',
    limit: 300,
    limitPattern:
      /limit: Number\(envConfigs\.assignment_media_access_rate_limit\) \|\| 300/,
  },
  {
    label: '作业媒体批量签发（assignment-media-batch）',
    file: 'src/routes/api/me/assignments/$assignmentId/media-access.ts',
    key: 'assignment-media-batch',
    limit: 300,
  },
];

for (const c of CASES) {
  test(`${c.label} 接入 enforceDbRateLimit（key=${c.key}，limit=${c.limit}，429 RATE_LIMITED）`, async () => {
    const source = await read(c.file);
    assert.match(
      source,
      /enforceDbRateLimit/,
      `${c.file} 缺少 enforceDbRateLimit`
    );
    const keyPattern = c.ipKeyed
      ? new RegExp(`key: \`${c.key.replace('$', '\\$')}\``)
      : new RegExp(`key: \`${c.key}:\\$\\{current\\.user\\.id\\}\``);
    assert.match(source, keyPattern, `${c.file} key 不匹配`);
    assert.match(
      source,
      c.limitPattern ?? new RegExp(`limit: ${c.limit}`),
      `${c.file} limit 不匹配`
    );
    assert.match(
      source,
      /windowMs: 60 \* 60 \* 1000/,
      `${c.file} 窗口应为 1 小时`
    );
    assert.match(
      source,
      /respErr\('RATE_LIMITED'/,
      `${c.file} 应返回 429 RATE_LIMITED`
    );
  });
}
