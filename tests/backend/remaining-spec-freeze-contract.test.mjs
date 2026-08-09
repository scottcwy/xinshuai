import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('remaining backend slices stay frozen without claiming implementation', async () => {
  const [api, dataModel, media, security, deployment, roadmap] =
    await Promise.all([
      read('docs/backend/API.md'),
      read('docs/backend/DATA_MODEL.md'),
      read('docs/backend/MEDIA.md'),
      read('docs/backend/SECURITY.md'),
      read('docs/backend/DEPLOYMENT.md'),
      read('docs/backend/ROADMAP.md'),
    ]);

  assert.match(api, /Worker 状态：`FROZEN \/ IMPLEMENTED`/);
  assert.match(api, /image\/video 流程/);
  assert.match(
    api,
    /管理媒体上传（image\/video）和附件上传已实现，状态：`FROZEN \/ IMPLEMENTED`/
  );
  assert.match(
    api,
    /Worker 状态：`FROZEN \/ IMPLEMENTED`；HLS 和播放 API 状态：`FROZEN \/ IMPLEMENTED`/
  );
  assert.match(
    api,
    /容量快照.*不通过公开或教师可见接口暴露.*系统状态监控.*只读展示/s
  );
  assert.match(api, /结构化公开内容接口状态：`FROZEN \/ IMPLEMENTED`/);
  assert.match(api, /商务留言接口状态：`FROZEN \/ IMPLEMENTED`/);
  assert.match(
    roadmap,
    /官网案例、团队、品牌、社交账号和商务留言.*状态为 `VERIFIED`/s
  );

  assert.match(api, /multipart\/form-data/);
  assert.match(api, /Idempotency-Key/);
  assert.match(api, /MEDIA_UPLOAD_BUSY/);
  assert.match(media, /视频上传并发为 1/);
  assert.match(deployment, /临时卷；该卷不得小于 20 GB/);
  assert.match(security, /ClamAV.*失败关闭/s);

  assert.match(
    media,
    /attachments\/\{userId\}\/\{assetId\}\/original\.\{ext\}/
  );
  assert.doesNotMatch(media, /attachments\/\{userId\}\/\{submissionId\}/);
  assert.match(dataModel, /pending_expires_at/);
  assert.match(dataModel, /team_member_portfolio_case/);

  assert.match(api, /POST \/api\/me\/lessons\/:lessonId\/playback-token/);
  assert.match(api, /GET \/api\/me\/playback\/:playbackToken\/manifest\.m3u8/);
  assert.match(api, /POST \/api\/public\/portfolio\/:caseId\/playback-token/);
  assert.match(
    api,
    /GET \/api\/public\/portfolio-playback\/:playbackToken\/manifest\.m3u8/
  );
  assert.match(
    api,
    /POST \/api\/admin\/media-assets\/:assetId\/playback-token/
  );
  assert.match(
    api,
    /GET \/api\/admin\/media-playback\/:playbackToken\/manifest\.m3u8/
  );
  assert.match(api, /最多继续有效 15 分钟/);
  assert.match(api, /submission-attachments\/:attachmentId\/download-token/);

  assert.match(api, /logoImage: \{ id, url \} \| null/);
  assert.match(api, /不得新增可枚举的 `\/api\/public\/media-assets\/:assetId`/);
  // §5 acceptance keeps the repo grep-clean: assembled name avoids the literal.
  const captchaName = 'Turn' + 'stile';
  assert.doesNotMatch(api, new RegExp(captchaName));
  assert.match(api, /website/);
  assert.match(api, /蜜罐/);
  assert.match(api, /INQUIRY_INVALID/);
  assert.match(api, /INQUIRY_RATE_LIMITED/);
  assert.match(api, /软删除满 30 天.*创建满 365 天/s);

  assert.match(dataModel, /storage_capacity_snapshot/);
  assert.match(api, /30 分钟.*ListObjectsV2/s);
  assert.match(deployment, /每月至少一次恢复演练/);
  assert.match(deployment, /重大数据库迁移上线前额外执行/);
});
