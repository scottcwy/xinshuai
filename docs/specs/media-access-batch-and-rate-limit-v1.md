# 学员端媒体访问批量签发与限流调整规格 v1（修订 v2，已吸收审查）

> 状态：`DRAFT`（修订版，待审查冻结，未实现）
>
> 关联规格：`docs/specs/assignment-attachment-preview-v1.md`（作业案例附件预览/播放，依赖本规格的批量端点）。
> 本规格解决生产已出现的「作业/视频加载不出来」：媒体访问凭证按「每媒体、每渲染、现场换」签发，且限流阈值过低，正常使用即触发 429。

## 1. 背景与问题（已线上定位）

- 现象：学员打开作业后，图片/视频「加载不出来」；Caddy 12h 内 `/api/me/assignments/*/media/*/access` 返回 **429 ×66、200 ×12**。
- 根因：
  1. **前端无凭证缓存**：作业媒体渲染时对每个附件逐个 `POST …/media/{assetId}/access` 换取临时访问 URL；页面切换/刷新会重复请求。
  2. **限流阈值过低**：`attachment-access:{userId}` 默认 30 次/小时（生产未配置 `ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT`），实测某用户 90 秒内打满 30 次。
  3. 同类高频路径 `me/lessons` 播放 token（60/h）存在同样风险（播放器每次挂载都请求，尚无 429 记录但病根相同）。
- 目标：**正常使用不触发限流**（请求量与附件数解耦）；异常/恶意流量仍有闸门；不改变媒体存储与权限模型。

## 2. 范围与边界

### 2.1 REQUIRED

1. **作业媒体与案例附件批量签发端点（新增，POST）**：
   `POST /api/me/assignments/{assignmentId}/media-access`
   - **方法用 POST**（与现有 access 端点一致，避免 GET 副作用：本端点会写 `rate_limit_event` 并预签名 URL）；响应加 `Cache-Control: no-store`，防止中间层缓存签名 URL。
   - 响应结构（字段统一，见 §3）：
     ```json
     {
       "code": 0,
       "data": {
         "media": [
           {
             "id": "…",
             "kind": "image|video|attachment",
             "mimeType": "…",
             "inlineUrl": "…",
             "downloadUrl": "…",
             "expiresAt": "…"
           }
         ],
         "attachments": [
           {
             "id": "…",
             "kind": "image|video|attachment",
             "mimeType": "…",
             "inlineUrl": "…",
             "downloadUrl": "…",
             "expiresAt": "…"
           }
         ]
       }
     }
     ```
   - **可见性枚举（显式定义）**：
     - `media[]`：`assignmentVersionAttachment`（本作业**已发布版本**引用，`extractAssetReferences` 已保证覆盖 contentDoc 内全部资产）**∪** `submissionAttachment`（**本人提交**引用），按 `assetId` 去重；过滤 `status='ready'`、`deletedAt IS NULL`、`bucketClass='private-business'`。
     - **未引用孤儿资产不进批量**——与单端点 `owner` 分支（`asset.ownerUserId === userId` 即放行）的差异是**有意为之**：批量端点按作业契约返回，编辑器内未保存/未绑定资产的预览由编辑器本地态兜底（沿用现状）。
     - `attachments[]`：`assignment-version-attachments` 中当前用户可见的条目（复用 `issueLearnerAssignmentAttachmentAccess` 的可见性判定：当前可见 / 本人历史提交 / 章节解锁）。
   - 内部复用 `signAssignmentMediaUrl`（媒体）与 `issueLearnerAssignmentAttachmentAccess` 的签发（附件，扩展出 inlineUrl，见关联 spec）；对外仅 1 次 HTTP。
   - 错误码与单端点完全对齐：`401 UNAUTHORIZED`、`404 NOT_FOUND`（作业/资产不存在）、`403 COURSE_ACCESS_REQUIRED`、`409 ASSIGNMENT_NOT_AVAILABLE`（availableFrom 未到）、`409 ASSIGNMENT_NOT_PUBLISHED`、`429 RATE_LIMITED`、`500 INTERNAL_ERROR`。
   - 限流：独立 key `assignment-media-batch:{userId}`，**300/小时**；**不**与 `attachment-access` 共享计数。
2. **前端作业页批量拉取 + 缓存**：
   - 作业媒体/附件渲染改为一次调用批量端点，结果进 React Query 缓存（key `['assignment-media-access', assignmentId]`，`staleTime` = 最小 `expiresAt` 减 60s 安全余量）；
   - 图片/视频/附件渲染直接读缓存 `inlineUrl`；**下载**直接读缓存 `downloadUrl`（媒体与附件均含 downloadUrl，避免下载走回逐资产请求）；
   - **提交成功后必须 `invalidateQueries(['assignment-media-access', assignmentId])`**（或 refetch 一次），使本人提交新增资产进入缓存，避免提交历史 ReadonlyDoc 渲染 miss；
   - **cache-miss / 批量失败回退**：回退到单媒体 `access` 或单附件 `access`（低频，计入 `attachment-access` 300/h）；失败（非 429）不缓存；429 展示可重试状态，不无限重试。
3. **限流阈值调整**（只动有证据/同病根的高频读路径）：
   - `attachment-access`（作业媒体/附件查看与下载共用 key）：30 → **300**/h，**保留** `ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT` env 覆盖；
   - `me/lessons` 播放 token（按用户）：60 → **300**/h（硬编码默认值；病根与媒体一致，播放器每次挂载都请求；**不新增 env 键**）；
   - `public/portfolio` 播放 token（按 IP）：**保持 60 不调整**——未认证端点且本次无 429 证据，放宽 5 倍会放大单 IP 滥用容量（如需 NAT 误伤治理另立）；
   - `assignment-submission`（**创建提交**的写接口）：**保持 10 不调整**——与本 429 事件无关，且 `maxAttempts` 已限制提交次数；不做无关的防滥用放宽；
   - 新增批量端点 key：300/h。
4. **学员端课程播放器 token 缓存**：
   - 缓存键 `['learner-playback-token', lessonId]`；进入播放器先读缓存，miss 才请求 `/me/lessons/{id}/playback-token`；
   - `shouldRenewPlaybackToken`（只允许 1 次续期）成功后**写回缓存**，避免下次挂载重新请求；
   - `staleTime` 按 token 剩余有效期减安全余量。
   - **公开端 `public/portfolio` 播放暂不纳入**：`PortfolioVideo` 每次挂载请求且无 renewal（播放超 10 分钟 token 过期报错）为已知限制，与本 spec 范围无关，另行评估。
5. **`rate_limit_event` 清理（落地实现）**：
   - 新增 `scripts/cleanup-rate-limit-events.mjs`（仿 `backup-postgres.mjs` 风格，独立脚本 + 外部 scheduler 每日执行）；
   - 删除谓词 `created_at < now() - interval '7 days'`（7 天窗口与 1 小时滑动窗口**无交集，不会误删窗口内计数**）；
   - **分批删除**（如 `DELETE … WHERE ctid IN (SELECT ctid … LIMIT 10000)` 循环）避免长事务/长锁；
   - 新增 `created_at` 索引（迁移 0020，forward-only `CREATE INDEX idx_rate_limit_event_created`）避免全表扫描；清理失败 **fail-open**（不阻断业务）。

### 2.2 非目标

- 不改 `auth`（登录/注册/找回/验证邮箱 5/10）与 admin 人工限流（`grading` 60、`reviews` 60、`audit-export` 10、`admin:user-create` 10）。
- 不做 COS 预签名图片直链、不做公开端播放 token 缓存与 renewal 修复（另行评估）。
- 不迁移业务数据、不改媒体存储结构、不改权限模型；附件/媒体下载行为不变（`downloadUrl` 语义不变）。

## 3. 数据与接口

- 常量（实现位置）：
  - `src/lib/rate-limit-db.ts` → 机制不变，仅各调用点 limit 调整；
  - 批量端点 `src/routes/api/me/assignments/$assignmentId/media-access.ts`（POST）；
  - `src/modules/media/assignment-access.ts` → 导出批量枚举与签发（复用 `signAssignmentMediaUrl`）；
  - `src/modules/media/download-service.ts` → 附件签发扩展 inlineUrl（关联 spec）。
- 字段命名：**统一 `id / kind / mimeType / inlineUrl / downloadUrl / expiresAt`**（`mimeType` 与现有媒体 access 契约一致，不使用 `type`）；`kind` 三值 `image|video|attachment`（与 `API.md` 一致）。
- 前端缓存：见 §2.1-2；下载一律读 `downloadUrl`。

## 4. 验收

- 契约测试（静态/单元）：
  - 默认阈值断言：`attachment-access=300`（env 覆盖保留）、`me/lessons playback=300`、`assignment-media-batch=300`；`public playback=60`、`assignment-submission=10` 不变（照 `write-route-rate-limit-contract.test.mjs` 模式）；
  - 批量端点可见性：返回 = 已发布版本引用 ∪ 本人提交引用，去重；**他人媒体绝不出现在列表中**（不做单 assetId 的 403/404 探测断言，单端点 NOT_FOUND vs COURSE_ACCESS_REQUIRED 语义维持现状，本 spec 不改变）；
  - `status='ready'` / `deletedAt IS NULL` / `bucketClass='private-business'` 过滤生效（processing/failed 资产不返回签名 URL）；
  - 响应含 `id/kind/mimeType/inlineUrl/downloadUrl/expiresAt`；`kind` 含 `attachment`；
  - 清理脚本：7 天边界、分批删除、索引存在性。
- 行为验证（本地/测试账号）：
  - 打开含多个附件/媒体的作业页 = 批量请求 **1 次**（断言网络仅 1 个 media-access 请求）；
  - 提交成功后缓存 invalidate，新提交媒体立即可见；
  - 下载用 `downloadUrl` 直接可用；
  - 正常学员使用不触发 429（以生产人工观察为准，不做依赖真实时钟的 CI 断言）。
- 生产验证：发布后观察 Caddy 429 归零、媒体/附件加载正常（人工抽查）。

## 5. 风险与边界

- **payload 上界**：`media[]` 为「已发布版本资产 + 本人全部提交资产」去重，`maxAttempts` 可为 null（不限提交次数）、每次提交 ≤100 个，极端场景可超 100；当前规模接受，**若单作业 >500 项则分页/截断（P2 另行实现，spec 先写上限 500 截断 + 前端提示）**。
- **写量合计**：同用户多 key（attachment-access + me playback + batch + auth 等）合计最高约 960 行/h；清理任务按**总量**设计，索引迁移 0020 必须与批量功能同批上线。
- **缓存一致性**：以服务端 `expiresAt` 为准，前端不自行延长；下载 URL 与 inline URL 同 TTL。
- **批量签发并发**：批量端点内逐个签发，任一个失败即整体失败（不产生部分凭证），前端整体重试。
- **附件/媒体共用 key 的计数**：媒体查看改批量后 `attachment-access` 计数大降，下载点击不会误伤。
- **与关联 spec 的契约**：本 spec 为批量端点的**权威契约**；`assignment-attachment-preview-v1.md` 以本 spec 的 `media[]/attachments[]` 结构与字段为准。

## 6. 文档同步与实施顺序

- **文档同步（发布必须）**：`docs/backend/API.md`（批量端点契约、access 双 URL）、`docs/backend/SECURITY.md`（"学员附件授权默认 30 次/小时…"更新为 300 及批量 key）、`docs/backend/DATA_MODEL.md`（rate_limit_event 索引 0020）。
- 实施顺序：
  1. 后端：批量端点（media[]+attachments[]）+ 阈值调整 + 附件双 URL + 索引迁移 0020 + 清理脚本；
  2. 前端：批量拉取/缓存/invalidate + 播放器 token 缓存；
  3. 测试与发布（本地构建 → 中转部署，数据零影响；迁移 0020 按既有迁移演练流程执行，属唯一新增 DDL）。
