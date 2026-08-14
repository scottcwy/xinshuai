# 安全、审计与可观测性

## 认证与会话

- 只使用 better-auth Cookie Session；不接受 Bearer 兼容。
- 生产 Cookie 必须为 `HttpOnly, Secure, SameSite=Lax`，写请求执行 Origin/CSRF 校验。
- 公众邮箱注册是否强制验证由统一 `email_verification_enabled` 策略决定：数据库 Settings > `EMAIL_VERIFICATION_ENABLED` > 默认 `true`。关闭时允许 active 未验证用户登录和使用其真实 RBAC 授权 API；`emailVerified` 始终保持数据库真实状态，不得伪造。例外（管理员背书）：管理员通过 `POST /api/admin/users` 创建的账号 `emailVerified` 直接置 `true`，属于管理员身份授予而非伪造，且该次授予必须落入 `user.created` 审计（`after` 记录 `emailVerified: true` 与 `emailHash`）。
- 登录失败统一提示，按 IP 和邮箱组合限流。
- 修改密码、禁用用户、移除管理角色或更改角色关键权限后，撤销受影响的活动 Session。
- 管理员不能直接修改或重置用户邮箱；本人邮箱变更要求同源 Origin、当次密码和新邮箱验证。
- 邮箱验证策略开关不适用于邮箱变更：邮箱变更始终要求真实验证链接完成后才切换登录邮箱。
- 邮箱变更复用 better-auth verification 和原生签名 token，TTL 为 1 小时且 latest-wins。邮件成功前不保留可消费 pending；验证成功后原子切换邮箱并撤销该用户全部 Session。
- 邮箱变更按用户执行 60 秒 1 次、滚动 1 小时 5 次的 PostgreSQL 限流。可用、已占用和发送失败都计数；已占用邮箱对调用方返回与可用邮箱相同的 202，防止枚举。
- V1 不实现 MFA，这是明确接受的安全欠账。

## 高风险操作

以下操作必须展示具体对象和后果，并要求操作人逐次重新输入当前密码：

- 确认线下收款和登记整单退款。
- 人工撤销课程访问资格。
- 删除自定义角色、修改角色权限、移除用户的 `admin` 角色。
- 创建用户（管理后台新建邮箱账号）。
- 禁用管理员。
- 回滚已发布站点内容。

密码验证结果不设可复用宽限期。验证密码、状态条件更新、业务副作用和审计必须在同一服务用例中执行，不得仅由 Dashboard 校验。

## 权限和对象边界

- 权限码由代码和迁移注册，Dashboard 只读。
- 每个管理接口先检查有效 `admin/teacher` 系统角色，再检查具体权限码；自定义角色不能单独绕过管理角色门禁。
- `GET /api/me/permissions` 返回的有效权限投影必须 `Cache-Control: no-store`，只用于 UI 展示；每个管理 API 仍实时鉴权。
- 教师只能访问 `course_teacher` 绑定课程的结构、作业、提交和进度。
- 普通 User 只能读写自己的进度和提交。
- 学员标签不参与鉴权。
- `free` 课程在邮箱验证策略开启时检查邮箱已验证；策略关闭时 active 用户可按当前 Session 和 RBAC 使用授权 API；`restricted` 课程始终检查有效访问资格。
- 媒体播放同时检查用户、课程、小节、资产归属和课程访问策略。

## 富文本

服务端使用白名单清洗器处理编辑器输出；具体库在实现时以已安装依赖和安全维护状态为准，文档不预先承诺未安装包。

允许段落、标题、列表、引用、表格、代码块、链接和受控图片。禁止：

- `script, style, object, embed, svg` 和任意 iframe。
- 所有 `on*` 事件属性。
- `javascript:`, `data:`, `file:` 等危险协议。
- 未经授权的外部图片地址。

同时生成纯文本摘要，并对 HTML、摘要、URL 和反馈设定服务端长度上限。

## 上传校验

1. 校验身份、对象权限和频率。
2. 新视频只处理小 JSON：服务端生成 Object Key、校验业务作用域并占用 PostgreSQL 幂等记录；应用不得解析新视频 multipart body。
3. 新视频 authorize 先校验 `video/mp4`/`video/webm`、扩展名、声明大小和配额，再校验 `COS_BUCKET == R2_PRIVATE_BUCKET`、region 一致性，最后签发只绑定单 Bucket + 单 Object Key 的短期 STS。
4. 浏览器直接完成 COS Multipart Upload；confirm 只读取数据库中的 `media_upload_session.sourceKey` 执行 HEAD，校验存在、大小和 Content-Type，不能信任客户端提交的 Key。
5. confirm 成功只写 `session=completed`、`asset=processing` 和唯一 `media_job=pending`；作业任务为 `video-scan`，后台视频任务为 `transcode`，ready 只能由 Worker 写入。
6. 图片、普通附件和迁移期兼容视频继续使用既有 Node 流式临时文件、真实 MIME、ClamAV/FFprobe 与 R2 写入链路；新视频不走这条路径。
7. 视频 Worker 从 COS 下载到受容量限制的临时文件后执行本地扫描和视频检查；ClamAV 不可用、超时或扫描错误时必须失败关闭，`EPIPE`、连接关闭、大小限制、COS 403 和网络异常必须转换为稳定业务错误码，不能以未处理异常暴露为 502/503。
8. 服务端始终按业务用途选择 Bucket；客户端不得指定 Bucket、Key、权限或 backup Bucket。
9. 上传、确认、取消或数据库写入失败后执行幂等补偿清理；对象删除失败不得回滚已落库的终态，必须由清理任务重试并可观测。

默认上限：图片 50 MB、管理端视频 5 GB；作业媒体（Assignment Media）单独执行 frozen 上限（合计最多 100 个、合计 ≤1 GB，不设单文件上限）。V1 不允许 SVG。

- 管理端 `kind=image` 固定进入公开 Bucket，`kind=video` 固定进入私有业务 Bucket；学员作业媒体只能通过 `/api/me/assignments/:assignmentId/media` 创建并固定进入私有业务 Bucket。历史遗留 `attachments/` 资产没有作业 scope，不允许绑定作业提交。
- 管理员按权限管理全部媒体；教师只能管理自己创建的资产，并只读查看所授课程已引用资产。任何私有媒体响应都不得返回 source/manifest Key 或永久 URL。
- 作业媒体按 actor + assignment 上传会话执行 frozen 限额（合计最多 100 个/合计 ≤1 GB，无单文件上限），同一作业的配额检查与预留由 assignment 行事务锁串行化。绑定保存/提交后资产退出在途计数，最终数量与大小在保存/提交时从 `contentDoc` 引用再次校验。历史遗留附件无新上传入口，存量对象由 24 小时清理 service 覆盖并保持幂等，生产调度由外部 scheduler 负责。
- 全局视频上传并发 1，图片和附件合计并发 4；上传幂等键保留 24 小时。上传槽位、频率和幂等判定使用 PostgreSQL，不使用进程内锁或 Redis。

## 外部内容抓取（AI Hot RSS）

- URL 来源：`AI_HOT_RSS_URL` 配置决定，默认 `https://aihot.virxact.com/feed.xml`；worker（`src/workers/ai-hot-sync.ts`）只接受 http/https 地址，非 http(s) 直接报错退出。
- 协议白名单：feed 条目 link 在解析（`parseAiHotFeed`）与写入（`syncAiHotPosts`）两处都只接受 http/https，非 http(s) 条目跳过，防止 `javascript:`/`data:` 等危险协议写入 `post.categories` 原文链接；前端渲染 href 前再做一次 http(s) 校验（双保险）。
- 响应约束：大小上限 2 MB（Content-Length 预检 + 流式读取计数，超限报错退出）、总超时 20 秒、最多跟随 3 次重定向且逐跳校验协议。
- SSRF 说明：当前加固是协议级白名单 + 重定向限制，不解析 DNS、不阻止私有网段地址；feed URL 必须来自可信配置（默认官方地址），不应配置为不可信第三方 URL。

## Release Blockers

已实现的课程安全边界：无课程范围的全局作业集合路由已删除；课程作用域作业接口执行 `course_teacher` 对象范围。发布态课程拒绝 PATCH、软删除、结构新增和教师替换，必须先显式下架；发布、下架及课程内容变更与审计写入同一事务。

以下规则仍为 `REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER`：

- 生产 Web、反向代理和 CDN 的 access log 必须脱敏 playback manifest 路径 token；完成部署级验证前不能宣称播放链路满足日志保密要求。
- 认证审计事件必须覆盖注册、登录成功、连续失败、退出、OAuth、验证邮件、密码重置、Session 撤销和限流拒绝；当前认证路由尚未把这些路径完整写入 `audit_log`。
- 注册、登录、验证邮件、密码重置、作业提交、批改、播放 token、CSV 导出和其他管理写操作必须使用 PostgreSQL 限流。当前 `getAuth()` 没有配置 better-auth 的 PostgreSQL database limiter，通用 `src/lib/rate-limit.ts` 也只是进程内 `Map`，不能作为多实例生产限流。
- 两个学员附件授权路由（作业版本附件 access、submission attachment download-token）当前也没有接入最小间隔限流；补齐前不能把附件授权链路描述为完成限流覆盖。

## 播放与下载授权

- 课程和管理预览使用有效 Cookie Session 加 10 分钟 scoped playback token；token 绑定用户和具体业务对象，不接受为认证 Bearer。
- 公开案例使用无需 Cookie 的 10 分钟匿名 token，但只绑定 active case 和其 ready video，不能访问课程媒体。
- Manifest 每次重新检查业务权限并将分片改写为 15 分钟 R2 签名 URL。资格撤销立即阻断新授权，但已签发分片存在最多 15 分钟残余窗口，这是 V1 明确接受的边界。
- 作业版本附件访问必须从 assignment-version attachment 生成短期签名地址：当前发布版本按课程访问策略授权，历史版本只允许存在本人同版本提交的用户读取。Submission attachment 下载 token 只允许提交所有者、负责对应课程的教师或拥有 `submissions.read` 的管理员。不存在裸媒体通用下载接口。

### Playback 日志脱敏

- `/api/me/playback/:playbackToken/manifest.m3u8` 是 token 出现在 URL 中的唯一课程播放协议例外。`src/server.ts` 的实际 Web 请求日志入口必须先调用路径规范化，只记录 method 和 pathname，输出 `/api/me/playback/[REDACTED]/manifest.m3u8`。
- 管理预览和公开案例 manifest 路径也执行同等 token 脱敏。日志不记录 query、Cookie、请求/响应 body、manifest 内容或 R2 签名分片 URL。
- Caddy、宿主机代理、云平台和 CDN 的 access/error log 位于应用进程之外，必须按 `DEPLOYMENT.md` 单独验证脱敏；不能用应用内脱敏代替边缘日志配置。

## 作业媒体安全（Assignment Media）

- 视频直传使用腾讯 COS 分片直传：授权接口签发短期、最小权限 STS 临时凭据，只允许指定 Bucket、指定服务端 Key（或严格前缀）、必要上传动作（Put/Initiate/List/UploadPart/Complete/Abort），默认 2 小时；授权时断言 `COS_BUCKET === R2_PRIVATE_BUCKET` 且 `COS_REGION === R2_PRIVATE_REGION`（上传与确认/签名共用同一私有 Bucket）；永久 SecretId/SecretKey 只在服务端 TC3 签名中使用，不得出现在客户端、响应、日志或错误信息。
- 生产服务端 CAM 身份只需要 `sts:GetFederationToken`；临时策略资源只绑定一个私有业务 Bucket 和一个服务端生成 Object Key，不得访问整个 Bucket 或备份 Bucket。`R2_BACKUP_*` 只给一次性备份/容量命令使用，不能注入 app/worker。
- COS CORS 只允许 `https://sseeaai.com` 及明确登记的管理域名，允许方法、请求头和暴露头以 `DEPLOYMENT.md` 为准，禁止 `Allow-Origin: *`；CAM/CORS 控制台配置必须由发布运维核对。
- 依赖说明：`cos-js-sdk-v5@1.10.1` 发布产物内嵌 `fast-xml-parser@4.5.0`；`pnpm.overrides` 将其在依赖树中固定为 5.10.1，仅清除依赖树中的 4.5.0（audit 不再报），不改变 COS 运行时 bundle 行为。COS 解析对象为腾讯云可信响应，残余风险低；上游发布新版本后应升级并移除 override。
- 客户端不能通过修改 Key、assetId、MIME、大小或 owner 绑定他人资源：对象 Key 由服务端生成并绑定上传者与资产 ID；作业会话绑定 `actorId + assignmentId`，后台会话固定绑定 `scopeType=admin-media + scopeId=assetId`。confirm/cancel 只允许会话创建者操作；跨用户操作必须同时通过业务作用域和 `media.write` 管理权限。保存/提交前服务端确认每个资产存在、`ready`、未删除、类型匹配且可被当前业务主体引用（学员只允许本人资产，发布端允许本人或媒体库资产）。
- 非视频上传的 Node 流式校验（真实 MIME、ClamAV、扩展名、大小）与视频完成确认的 HEAD 核对（存在、大小、Content-Type）都不可由前端限制替代；前端限制只是体验优化。
- 直传错误只使用稳定错误码：`COS_STS_UNAVAILABLE`、`COS_UPLOAD_FORBIDDEN`、`MEDIA_UPLOAD_SESSION_INVALID`、`MEDIA_UPLOAD_SESSION_EXPIRED`、`MEDIA_UPLOAD_CONFIRM_MISMATCH`、`MEDIA_STORAGE_UNAVAILABLE`、`MEDIA_SCAN_UNAVAILABLE`、`MEDIA_INFECTED`、`MEDIA_FFPROBE_UNAVAILABLE`、`MEDIA_VIDEO_STREAM_MISSING`、`MEDIA_DISK_SPACE_UNAVAILABLE`、`MEDIA_UPLOAD_BUSY`、`IDEMPOTENCY_CONFLICT` 和 `FORBIDDEN`。Provider 错误消息、长期凭据、临时 Secret、COS Token、签名 URL 和视频内容不得进入响应或日志。
- cancel 和过期清理将 pending 会话置为 `cancelled` 或 `expired`，预留资产软删除并尽力删除源对象；对象清理失败不能使数据库状态回滚，必须由清理任务重试并产生可观测记录。
- 私有资源签名 URL 默认 10 分钟，播放/下载按需重新授权；临时 URL 不写入数据库、正文、日志或错误上报。新内容路径不使用未清洗的 `dangerouslySetInnerHTML`；表格与资产节点的可编辑属性经服务端白名单规范化。
- 上传、确认、取消、保存、发布、批改与媒体删除写审计，审计不复制文件内容或临时 URL。
- 被草稿、发布版本、历史版本或 Submission 引用的资产不得删除（`409 RESOURCE_IN_USE`）；COS 未完成分片由生命周期规则清理，未绑定资产由应用清理任务幂等清理并产生可观测失败。

## 限流

第一版优先使用 PostgreSQL 限流；上传、留言和邮箱变更不能仅依赖进程内限流。必须覆盖：

- 注册、登录、验证邮件和密码重置。
- 联系咨询。
- 图片、附件和视频上传。
- 作业提交、批改和其他管理写接口。
- 播放 token。
- CSV 导出。

公开留言以隐藏蜜罐字段 `website` 拦截全字段自动填充类机器人：非空即返回 `400 INQUIRY_INVALID` 且不落库。同一 IP 10 分钟最多 5 次、24 小时最多 20 次，全局 1 小时最多 100 次；所有尝试计数，蜜罐不能替代数据库限流和内容去重。留言防刷为服务端内置，无外部人机验证依赖。当前路由另有 500ms 的进程内最小间隔保护，只用于削减同一实例内的瞬时重复请求，不跨实例共享，也不能作为生产配额或安全边界。

创建账号（`POST /api/admin/users`）按操作人维度 `admin:user-create:{actorId}` 限流 10 次/小时（actor-only，成功与失败均计数、不重置），置于当前密码校验之前。当前实现状态：上传、商务留言、邮箱变更和认证敏感端点（注册、登录、验证邮件、密码重置）已有数据库限流；认证限流由 `src/routes/api/auth/$.ts` 包装层在进入 better-auth 前执行（key 按 4.1 维度：登录/密码重置为 `auth:{action}:{ip}:{emailHash}`，注册/验证邮件为 `auth:{action}:{ip}`），超限返回 `429 RATE_LIMITED` 且不进入 better-auth，并写 `auth.rate_limited` 审计；登录成功时清空该 key 的计数（防爆破针对失败尝试，正常重复登录不累积）。作业提交（10 次/小时）、批改（grading/reviews，60 次/小时）、播放 token（学员 300 次/小时、管理 60 次/小时、公开案例按 IP 60 次/小时）、CSV 导出（10 次/小时）、学员附件授权（作业版本附件 access、作业媒体 access、提交附件下载令牌，默认 300 次/小时）与管理端作业附件 access（默认 300 次/小时）已由批次 B2（B5）逐路由接入共享限流；两者 key 均为 `attachment-access:{userId}`，均可通过 `ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT` 覆盖（e2e 用它调高额度避免并行 suite 打穿预算，生产保持默认），超限返回 `429 RATE_LIMITED`；作业媒体批量签发使用独立 key `assignment-media-batch:{userId}`（300 次/小时，硬编码默认值，不与 `attachment-access` 共享计数，正常使用请求量与附件数解耦）。批量端点的 `media[]` 不按章节解锁门控（与单媒体 access 端点一致，spec 定义如此）：向持有课程资格但所在章节尚未解锁的学员一次性枚举并签发已发布版本全部媒体资产凭证，`attachments[]` 会正确隐藏未解锁附件；若章节门控对媒体也生效，需单端点与批量端点一起修改（超出 media-access-batch 规格范围，属已知边界）。`rate_limit_event` 由每日清理任务按 `created_at` 超过 7 天分批删除（`scripts/cleanup-rate-limit-events.mjs`，依赖迁移 0020 的 `idx_rate_limit_event_created`，失败 fail-open 不阻断业务）；其他管理写操作仍按需补齐。`src/lib/rate-limit.ts` 的 `Map` 不能跨 Worker、Web 多实例或重启保持状态，并且当前从 `x-forwarded-for` 直接取第一个地址；可信代理链和真实客户端 IP 解析尚未冻结（由批次 A 的 A3 保证）。

## 审计日志

必须记录：

- 注册、登录成功、连续失败、退出、OAuth、验证邮件、密码重置、Session 撤销、限流拒绝和用户禁用。
- `profile.update`、`email_change.requested`、`email_change.completed`、`user.created`（管理员创建账号）和 `user.status_changed`。
- 角色变更和 `role.permissions_changed`；普通 GET 和无状态变化的幂等请求不重复写业务审计。
- 课程发布、删除、结构调整和教师绑定。
- 课程资格赠送、撤销、确认收款和整单退款。
- 每次作业批改和批改失效。
- 站点内容发布、回滚，内容和媒体删除。
- 媒体任务最终失败和人工重试。
- 商务留言 read 状态变化、软删除和恢复；审计只记录留言 ID 和状态，不复制联系人信息或正文。
- CSV 导出的资源类型和筛选摘要。

审计至少保留两年。任何 Dashboard 用户都不能修改或删除审计；只允许系统保留策略归档或清理。密码、currentPassword、Session、Cookie、验证 token、完整邮箱、R2 Secret、敏感配置和完整敏感请求体不得进入日志；邮箱只记录掩码或哈希。

当前实现状态：业务写入审计、邮箱变更、RBAC、课程、媒体、留言、告警和导出事件已接入；认证审计已由 `src/routes/api/auth/$.ts` 包装层接入：`auth.login`/`auth.register`/`auth.logout`/`auth.password_reset_request`/`auth.email_verified`/`auth.rate_limited`，字段含 `outcome`（success/failed/limited）、SHA-256 `emailHash`、`ip`、`userAgent`、`actorId`（已登录操作尽力解析），禁止入库密码/token/Session/Cookie/完整邮箱；审计写入失败 catch 且不阻断认证。OAuth 与 Session 撤销事件无法从包装层稳定识别，仍为剩余项。

禁用用户和移除管理员资格时，最后一名有效管理员检查必须在数据库事务中按稳定顺序锁定有效 admin 角色映射及对应用户，再重新计算。不得依赖进程内锁或 Redis。

## 可观测性与告警

- API、Worker 和 Caddy 输出 JSON 日志到 stdout，Docker 启用大小和文件数轮转。
- `/health/live` 只判断进程存活；`/health/ready` 检查 PostgreSQL 和必要配置。
- Worker 每 30 秒写入心跳；超过 2 分钟未更新生成告警是冻结要求。stale detector 与告警通知已由批次 B2（B6）接线：`src/workers/worker-stale-check.ts` 按 `MEDIA_WORKER_HEARTBEAT_STALE_MS`（90 秒）判定，stale 时写 `worker_heartbeat` critical 告警并复用 `createEmailProvider`（Resend）发邮件（收件人 `OPS_ALERT_EMAIL`）；已存在同类型 open 告警时跳过邮件防风暴；恢复时 resolve 同类型 open 告警；stale 时进程退出码非零。外部调度仍由部署环境负责。
- 媒体错误使用稳定 `error_code`，管理员可见消息必须脱敏。商务留言通知邮件失败使用 `inquiry_notification_failure` 告警，告警消息只说明通知失败，不复制访客邮箱、姓名或正文。
- 腾讯云监控负责 CPU、内存、磁盘和实例不可达告警。
- 目标运维环境通过邮件发送备份失败、Worker 无心跳、媒体连续失败和容量阈值告警；Worker 无心跳的 stale detector 与邮件通知已接线（B6），备份失败、媒体连续失败、容量阈值告警的邮件通知链路仍待接线；外部 scheduler 由部署环境负责。

V1 不引入 Prometheus、Grafana、ELK 或分布式链路追踪。

## 阻断式安全测试

至少覆盖：未登录 `401`、无权限 `403`、教师不能访问未绑定课程或其他教师私有媒体、用户不能读取他人提交或附件、资格过期/撤销/退款后不能获取新 manifest、公开案例 token 不能读取课程视频、免费课程不能人工批改、重复确认不重复授予、伪造 MIME 被拒绝、ClamAV 不可用时上传失败、幂等键冲突、上传租约超限、蜜罐命中、高风险操作缺少密码时被拒绝。
