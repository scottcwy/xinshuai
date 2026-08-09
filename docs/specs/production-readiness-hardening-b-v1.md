# 生产加固批次 B：认证限流与审计、写接口共享限流、Worker 心跳告警 v1

> 状态：`FROZEN`（本规格是批次 B 的唯一实施依据；实现状态：`IMPLEMENTED`，B1-B6 已随 PR-B1/PR-B2 落地）
>
> 核对基准：最新 main = `551b059`（2026-08-09 拉取确认），SECURITY.md 相关缺口表述在该版本仍成立。
> 依赖批次 A 的 A3（Caddy X-Forwarded-For 覆盖）提供可信客户端 IP。实施完成后，本文件与代码、迁移、测试和 `docs/backend/SECURITY.md` 必须保持同构。

## 1. 目标

为认证接口接入 PostgreSQL 共享限流与审计留痕；为文档点名的写接口接入共享限流；为 Media Worker 心跳补齐 stale 检测与告警闭环（写告警 + 邮件通知）。

## 2. 范围与边界

### 2.1 REQUIRED

- B1 通用 DB 限流 helper：新增 `src/lib/rate-limit-db.ts`，导出 `enforceDbRateLimit({ key, windowMs, limit, now? }): Promise<boolean>`（放行返回 true）。实现复用 `upload-requests.ts` 既有范式：PostgreSQL `pg_advisory_xact_lock(hashtext(key))` 串行化 + 窗口内计数 + 超限返回 false + 事件行插入；数据库错误时 **fail-open**（返回 true，不阻断主流程）。
- B2 数据模型：新增 `rate_limit_event` 表迁移（`id uuid pk`、`key text not null`、`created_at timestamptz not null default now()`，索引 `(key, created_at)`），同步 `schema.postgres.ts`。不重构留言 `inquiryAttempt` 与上传 `mediaUploadRequest` 的既有表。
- B3 认证限流：`src/routes/api/auth/$.ts` 包装 `handle()`，对 `sign-in/email`、`sign-up/email`、`reset-password/request`、`verify-email` 先执行限流，超限返回 `429` 且不进入 better-auth。请求体只能读一次，必须用 `request.clone()` 后再转发。key 维度按 4.1：登录与密码重置为 `auth:{action}:{ip}:{emailHash}`；注册与验证邮件为 `auth:{action}:{ip}`（仅按 ip，否则同一 IP 可用不同邮箱绕过单 IP 配额）。登录成功时清空该 key 的计数（防爆破针对失败尝试，正常重复登录不累积；实施确认）。
- B4 认证审计：同一包装层在 handler 返回后写审计。事件词表与字段见第 4 节；审计写失败必须 catch，不得阻断认证主流程。需要 `src/modules/audit/service.ts` 增加非事务 `writeAuditLog(input)` helper（薄封装，不改现有事务版）。
- B5 写接口共享限流：以下端点逐个接入 `enforceDbRateLimit`，超限返回 `429` 与稳定错误码：
  - 作业提交：`/api/me/assignments/$assignmentId/submissions`（key 按 userId）
  - 批改：`/api/admin/grading`、`/api/admin/submissions/$submissionId/reviews`（key 按 userId）
  - 播放 token：`/api/me/lessons/$lessonId/playback-token`、`/api/admin/media-assets/$assetId/playback-token`、`/api/public/portfolio/$caseId/playback-token`（key 按 userId / IP）
  - CSV 导出：`/api/admin/exports/audit-logs[.]csv`（key 按 userId）
  - 学员附件授权：`/api/me/attachments/*/access`、`/api/me/assignments/*/media/*/access`、`/api/me/assignment-version-attachments/*/access`（key 按 userId）
- B6 Worker 心跳告警：新增 `src/workers/worker-stale-check.ts`，查询 `worker_heartbeat` 最新 `lastSeenAt`，超过 `MEDIA_WORKER_HEARTBEAT_STALE_MS`（90s）判定 stale：写入 `systemAlert`（type=`worker_heartbeat`、severity=critical）并复用 `createEmailProvider`（Resend）发送邮件；恢复时把同类型 open 告警 resolve。防告警风暴：已存在同类型 open 告警时跳过邮件。退出码：stale 为非零。

### 2.2 非目标

- 不启用 better-auth 内置 rateLimit（避免引入其私有 `rateLimit` 表与版本耦合）。
- 不改造留言/上传现有专用限流表与逻辑。
- 不做 MFA、不改登录页、不接 CVM 部署通道。
- 不覆盖批次 C 的 ClamAV/迁移/恢复演练。

## 3. 现状问题与决策

- 最新 main（`551b059`）的 `docs/backend/SECURITY.md` 仍明确：认证通用限流、作业提交、批改、播放 token、CSV 导出、两个学员附件授权路由及其他管理写操作仍需补齐 PostgreSQL 共享限流覆盖；`src/lib/rate-limit.ts` 的 `Map` 不能跨实例，且 IP 取自 XFF 首段。本批次接 DB 共享限流；IP 可信由批次 A3 保证。
- 认证审计缺口（注册/登录成功失败/退出/OAuth/验证邮件/密码重置/Session 撤销/限流拒绝）由 B4 覆盖；OAuth 与 Session 撤销事件若 better-auth 无法稳定识别，至少记录可识别事件并在文档标注剩余项。
- 选自建 PG 限流而非 better-auth 内置：与 `inquiryAttempt`/`mediaUploadRequest` 同构、可审计、无新私有表；代价是自维护窗口逻辑（已由契约测试覆盖）。
- Worker 心跳表与 `checkMediaWorkerHealth()` 已存在（`media-healthcheck.ts` 已接线为容器 healthcheck），缺的是定期外部检查 + 通知闭环，B6 补齐。

## 4. 数据 / 接口

### 4.1 限流默认值（实施时可微调，调整需同步更新本规格）

| 场景                           | key 维度       | 默认值          |
| ------------------------------ | -------------- | --------------- |
| 登录失败防爆破                 | ip + emailHash | 5 次 / 10 分钟  |
| 注册                           | ip             | 10 次 / 10 分钟 |
| 密码重置请求                   | ip + emailHash | 5 次 / 10 分钟  |
| 验证邮件                       | ip             | 10 次 / 10 分钟 |
| 作业提交                       | userId         | 10 次 / 小时    |
| 批改（grading/reviews）        | userId         | 60 次 / 小时    |
| 播放 token（me/admin）         | userId         | 60 次 / 小时    |
| 播放 token（public portfolio） | ip             | 60 次 / 小时    |
| CSV 导出                       | userId         | 10 次 / 小时    |
| 学员附件授权                   | userId         | 30 次 / 小时    |

### 4.2 认证审计事件词表

- action：`auth.login` / `auth.register` / `auth.logout` / `auth.password_reset_request` / `auth.email_verified` / `auth.rate_limited`。
- 字段：`action`、`outcome`（success / failed / limited）、`emailHash`（SHA-256，禁止明文邮箱）、`ip`、`userAgent`、`actorId`（已登录操作尽量解析，登录前为 null）。
- 禁止入库：密码、currentPassword、验证 token、Session、Cookie、完整邮箱。

### 4.3 stale 判定

- 复用 `MEDIA_WORKER_HEARTBEAT_STALE_MS = 90_000`；`systemAlert` 复用现有表与 `assertAlertType` 词表（`worker_heartbeat` 已注册）。

## 5. 验收

### 5.1 契约测试（`tests/backend/`，随 `pnpm test:backend` 执行）

- `rate-limit-db-contract.test.mjs`：窗口内第 N+1 次拒绝；窗口滑动后放行；不同 key 互不影响；并发同 key 在 advisory lock 下放行数不超过 limit；DB 错误 fail-open。
- `auth-rate-limit-contract.test.mjs`：敏感端点第 N+1 次返回 `429`；限流拒绝写入 `auth.rate_limited` 审计。
- `auth-audit-contract.test.mjs`：登录失败/成功记录存在；`emailHash` 为哈希非明文；不含密码/token 字段。
- `write-route-rate-limit-contract.test.mjs`：5 类端点接入断言（静态源码断言，防回归）。
- `worker-stale-check-contract.test.mjs`：旧心跳 → stale + 写告警 + 邮件去重；新心跳 → ok；重复运行不重复发邮件。

### 5.2 手动 smoke（本地 prodlike 栈）

1. 注册 → 登录 → 连输 5 次错密码 → 第 6 次 `429`。
2. 审计页可见登录失败与限流拒绝记录，邮箱为掩码/哈希。
3. 作业提交 / CSV 导出触发限流，错误码稳定。
4. 手动停止 media-worker 容器 → 2 分钟后运行 stale 检查 → Dashboard 出现 `worker_heartbeat` critical 告警；恢复后告警 resolve。

### 5.3 总体验收

- `pnpm verify` 全绿；`pnpm test:backend` 新增测试全部通过。
- 生产环境 `/health/ready` 不因本批次新增依赖而改变语义。

## 6. 风险与回撤

- 认证包装层是唯一高风险改动点：必须 `request.clone()` 处理 body 只读；审计失败 catch；限流 fail-open。契约测试覆盖。
- 新增迁移为纯加表（forward-only 兼容），回撤 PR 后该表可保留不删除。
- 建议拆两个 PR：PR-B1（B1-B4 + 迁移 + 对应测试）、PR-B2（B5-B6 + 对应测试），各自独立验证。
