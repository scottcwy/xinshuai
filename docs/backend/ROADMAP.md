# 整体重构实施路线

> 发布策略已决定为整体替换上线。下列阶段是实现顺序，不是生产分阶段灰度。所有阻断验收通过后才能一次上线。

## 1. 契约与基础设施

实现状态：`IN_PROGRESS`

- 验收证据：backend 测试、`pnpm build`、类型检查和 `git diff --check` 需要每轮新鲜执行；现有 PostgreSQL migration 已在临时 PostgreSQL 16 数据库完成 `drizzle-kit migrate` 和表/外键/索引核对。当前仓库采用 forward-only migration，没有安全 down migration；生产 rollback 必须走上线前备份恢复。具体命令结果不在路线图中固化。

- 切换并验证 PostgreSQL Schema、forward migration 和备份恢复回滚边界。
- 固化 `/api/admin/*`、`/api/me/*`、`/api/public/*` 命名空间。
- 统一 envelope、HTTP 状态、稳定错误码和 `{ items, total, page, pageSize }` 分页。
- 删除旧 Bearer、旧登录、旧分页和旧路径兼容。
- 完成三 R2 Bucket、Docker Compose、Caddy、备份、健康检查和告警。

## 2. 身份与权限

实现状态：`IN_PROGRESS`

- 已实现验收证据：身份/RBAC 契约测试、RBAC 策略测试、Origin/当前密码测试和课程教师策略测试通过；类型检查和构建门禁已恢复，真实邮件投递仍依赖联调环境配置。
- 当前用户资料、邮箱变更、完整用户读取/状态管理、管理角色双层门禁、角色权限读取和 `GET /api/me/permissions` 已实现并通过后端契约验收；真实邮件投递仍依赖联调环境配置。
- 管理后台创建账号（`POST /api/admin/users`，邮箱+密码、`emailVerified` 管理员背书、`user.created` 审计、`409 EMAIL_EXISTS`、操作人维度 10 次/小时限流）已实现，状态为 `IMPLEMENTED`。

- 开放邮箱注册；邮箱验证策略默认强制，可由 `email_verification_enabled` 按数据库 Settings > `EMAIL_VERIFICATION_ENABLED` > 默认值配置，不提供邀请码门槛。
- 固化 `admin/teacher` 内置角色，权限码改为代码注册和 Dashboard 只读。
- 实现自定义角色和角色权限映射，保护最后一名管理员。
- 实现 `course_teacher` 多教师绑定和对象级鉴权。
- 实现高风险操作逐次当前密码验证。
- 已补齐 profile、email-change、用户状态与列表/详情、角色权限读取，以及当前用户有效权限投影。
- 发布阻塞项仍未完成：注册、better-auth 登录成功/失败、退出、OAuth、验证邮件、密码重置、Session 撤销和限流拒绝尚未完整写入 `audit_log`；better-auth 尚未配置 PostgreSQL database limiter，通用 `src/lib/rate-limit.ts` 仍是进程内 `Map`，注册/登录、作业提交、批改、播放 token、CSV 导出、学员附件授权和其他管理写操作尚未完成 PostgreSQL 共享限流覆盖。

## 3. 内容与课程

当前阶段状态：`IN_PROGRESS`

- `site-config/home-content` 的 Key 白名单、草稿、预览、发布版本、回滚、乐观锁和审计已完成并通过切片验收。
- `site-config/home-content` 字段级固定 JSON Schema 已实现并通过 35 个边界测试，状态为 `VERIFIED`；草稿、发布、回滚、版本读取和公开读取均复用同一 Schema。
- 课程、章节、小节、作业、`free/restricted` 策略和课程发布结构校验子切片已为 `IMPLEMENTED`；课程发布已接入关联 `media_asset` 的 `ready` 查询。
- 学员课程详情已使用 `assignmentIds[]` 和有序 `assignments[]`；管理端课程详情仍有 legacy `lesson.assignmentId` 写入路径，M:N 绑定接口虽已存在，前端接入、排序控件和旧字段收口仍是当前产品正确性阻塞。作业发布不会推进课程快照，跨课程发布校验和课程级作业列表重复语义也待补齐。

- 官网案例、团队、品牌、社交账号和商务留言的字段、公开语义、蜜罐防刷、保留策略及管理 API 已冻结并实现，状态为 `VERIFIED`；公开案例播放授权已实现，状态为 `FROZEN / IMPLEMENTED`。
- 公开课程目录与课程详情只返回已发布课程和公开目录摘要，已 `VERIFIED`；不暴露作业内容、私有媒体标识或地址。
- `site-config/home-content` 中文固定 Schema、草稿、内部预览、发布历史和回滚。
- 课程、章节、小节、作业和 `free/restricted` 访问策略。
- 课程发布结构和媒体 `ready` 校验。

## 4. 媒体与学习

当前基础子切片状态：`VERIFIED`；学习目录、本人小节读取和进度已实现并通过验收。管理媒体上传（image/video）、独立 Worker、媒体管理、HLS、播放与下载授权已实现，状态：`IMPLEMENTED`。学员资格 `courseId` 筛选、提交媒体按作业版本统一执行合计最多 100 个/合计 1 GB 的事务限制，本人批改历史接口已实现；playback 应用请求日志已脱敏，仓库外 Caddy/CDN 验收仍是生产阻断项。

- `media_asset/media_job` 基础模型、入口元数据、三 Bucket Key policy、流式临时文件边界、ClamAV/FFprobe 适配接口、上传幂等/槽位租约、视频上传和租约 Worker、媒体管理 API、人工重试、HLS、公开案例播放和附件下载已实现并通过媒体契约测试，状态为 `IMPLEMENTED`。未绑定附件清理、软删除媒体 R2 补偿删除和 stale processing/Worker 心跳告警仍缺生产调度闭环。
- 作业域媒体删除/取消与生命周期（assignment-media-lifecycle-fix-v1）：管理端/学员端作业媒体 DELETE（先锁行、归属覆盖、attachment kind、幂等、配额即时释放）、作业域管理端 cancel-processing 路由、删除作业级联释放版本附件（保留有提交历史版本）、学员作业摘要开放/截止/次数字段、文档 schema v2 与 `assetImageRow` 服务端校验已实现（阶段 1），状态为 `IMPLEMENTED`；前端托盘真删（ready/error 调 DELETE 并同步移除正文节点）、正文“从正文移除”文案、管理端作业域取消按钮、学员端开放/截止/剩余次数/限额与提交不可改提示、提交携带 schema 版本已实现（阶段 2）。图片行节点编辑器（contentDOM、并排/取消并排工具栏、多图自动成行、剪贴板/sanitize 白名单）与只读/批改 flex 渲染已实现（阶段 3）。
- 单码率 HLS、私有分片和短时播放授权。
- `/learn` 所需免费/受限课程读取、进度和历史保留。
- 学习目录、本人小节读取、进度写入和历史进度读取当前为 `VERIFIED`；播放 token 与 manifest 已冻结并实现，状态为 `IMPLEMENTED`。
- 不可变作业提交、独立批改记录、附件实体和 restricted 提交的只读资格校验当前为 `VERIFIED`；Schema、`course_access_grant` 只读依赖、不可变 service 核心、事务审计和管理/本人路由已实现并通过切片测试。资格创建、赠送、延期、撤销、退款和订单已在阶段 5 `VERIFIED`。

## 5. 资格与课程订单

实现状态：`VERIFIED`。

- 独立 `course_access_grant` 历史、人工赠送、累计顺延和对应撤销已 `VERIFIED`。
- 一人一课线下课程订单、`pending` 创建、确认收款、取消和整单退款已 `VERIFIED`。
- 确认收款和退款在同一事务内处理订单、对应资格和审计；不实现部分退款、多课程订单或批量导入。

## 6. 运维与交付

当前实现状态：`IN_PROGRESS`。审计查询、系统告警读取/解决和当前筛选 CSV 导出已 `VERIFIED`；三 Bucket 容量阈值策略、备份/恢复检查脚本、CI/CD quality gate 和对象存储容量采集已 `IMPLEMENTED`，生产调度与临时数据库恢复演练仍待部署环境执行。

- 审计只读查询、审计导出自身留痕、告警读取和解决已 `VERIFIED`。
- 当前筛选 CSV 只导出白名单字段，单次最多 10000 行，已加入公式注入防护。
- 后端联调前置检查、可重复 PostgreSQL fixture seed、Cookie Session Smoke Test 和交接文档已 `IMPLEMENTED`；真实账号、邮件验证、本地 PostgreSQL 和 HTTP Smoke 仍需在联调环境执行。
- 三 Bucket 容量阈值策略、80%/90% 告警判定、对象存储 ListObjects 采集和 PostgreSQL 快照已实现为内部运维命令；V1 起容量快照由管理员系统状态监控只读展示（`/api/admin/operations/status`），不通过公开或教师可见接口暴露，也不阻断上传。仓库中的采集命令仍是一次性进程，30 分钟调度和采集失败告警需要外部运维环境接线。
- 备份/恢复检查脚本、CI/CD quality gate、生产人工审批和回滚流程以 DEPLOYMENT.md 为准，仓库交付物已 `IMPLEMENTED`；Docker 镜像 workflow 的 PostgreSQL 构建参数、PR 不登录/不推送、不注入生产 Secret，且 `.dockerignore` 不纳入生产环境文件，已通过 `docker-build-contract.test.mjs` 验证为 `VERIFIED`。备份脚本仍是一次性命令，生产每日调度、失败告警邮件、Compose 运维编排和真实恢复证据仍需部署环境。
- 直接依赖安全下限、兼容传递依赖 pin 和 `pnpm audit --audit-level=high` 门禁已 `VERIFIED`；当前审计仍可能报告 low/moderate 风险，必须持续跟踪。

## 上线阻断标准

1. 数据库迁移和回滚演练通过。
2. 数据库备份可在 `RTO <= 4h` 目标内恢复，并满足 `RPO <= 24h`。
3. `admin/teacher/User` 权限与教师课程对象边界测试通过。
4. 免费/受限学习、资格顺延/撤销、订单确认/退款全部通过。
5. 媒体上传、转码、重试、播放授权和容量限制通过。
6. 提交/批改历史、内容发布/回滚和高风险密码确认通过。
7. 认证成功/失败/退出审计、关键入口 PostgreSQL 限流、格式、类型、构建、集成测试和安全扫描通过。
8. Caddy、宿主机、云平台和 CDN 的 playback manifest access/error log 脱敏验收通过。

所有项通过后仍需人工批准生产发布，并执行维护窗口、停写、上线前完整备份和 smoke test。

## 明确不做

- 旧管理后台及任何旧 API 兼容。
- 课程在线支付、支付 webhook、通用订阅、积分和邀请码业务。
- 线下订单批量导入、多课程订单和部分退款。
- 免费课程人工批改。
- 英文业务内容和多语言发布。
- MFA 和用户自助注销。
- Redis/BullMQ、Kubernetes、PostgreSQL 高可用、DRM、多码率、Prometheus/Grafana/ELK 和分布式追踪。
