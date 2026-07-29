# 后端架构

> 本文档定义机器侧边界。Dashboard 的页面、导航和交互见 [Dashboard 文档](../dashboard/README.md)。

## 总体结构

```text
Browser
  -> Caddy :80/:443
  -> TanStack Start app :3000
       -> API routes
       -> PostgreSQL
       -> Cloudflare R2
       -> ClamAV

Media Worker
  -> PostgreSQL media_jobs
  -> FFmpeg / FFprobe
  -> private-business R2 bucket
```

只有 Caddy 对公网开放。应用、PostgreSQL、ClamAV 和 Worker 位于 Docker 内部网络；`3000/5432/3310` 不对公网发布。

## 代码边界

- `src/routes/api/`：鉴权、参数解析、调用业务服务、响应封装。
- `src/modules/`：课程、资格、作业、媒体、留言、订单和审计规则。
- `src/core/`：数据库、认证、存储、邮件等通用基础设施。
- `src/config/db/schema.postgres.ts`：生产数据库权威 Schema。

路由不得直接承载状态机、复杂事务或 FFmpeg 工作。Dashboard 通过 API 消费业务能力，不定义或重复实现业务规则。

## API 边界

- `/api/admin/*`：Dashboard 管理操作。
- `/api/me/*`：登录用户的学习、进度、提交与个人数据。
- `/api/public/*`：官网只读的已发布内容。
- `/api/auth/*`：better-auth 认证、邮箱验证和 Session。

API 不在路径中增加版本号。所有调用方与后端同仓同步发布，破坏性变更通过同一次代码、数据库和前端发布完成。

## 认证与身份

- 官网、`/learn` 和 `/admin` 共用 better-auth Cookie Session。
- 公众可以通过邮箱注册；邮箱验证是否作为登录和课程 API 前置条件由 `email_verification_enabled` 统一策略决定，默认开启。关闭时 `emailVerified=false` 仍是事实状态，不阻止 active 用户使用其真实授权。
- V1 不使用邀请码门槛，不提供用户自助注销。
- V1 不实现 MFA；确认收款、退款、撤销资格、角色高风险变更和内容回滚需要逐次重新输入当前密码。
- 管理员不能直接修改用户邮箱，也不提供管理员邮箱重置接口；本人邮箱变更必须校验当前密码并由新邮箱完成验证。
- 身份认证与业务授权保持分离：better-auth Session 只承载认证身份，RBAC 不写入 Session；`GET /api/me/permissions` 按请求从 PostgreSQL 计算当前用户有效权限投影，并设置 `Cache-Control: no-store`。

旧 `mg.staraigc.cn` 完全废弃。不提供 Bearer Session、用户名兼容登录、旧路径、`data.list` 或旧字段兼容。

## RBAC 与对象权限

- 内置管理角色只有 `admin` 和 `teacher`；内部名称不得修改或删除，展示名称可修改，权限映射由代码维护。
- 权限码由代码和迁移注册。Dashboard 不得创建、修改或删除权限码。
- 管理员可以创建、修改和删除自定义角色，并为角色选择已注册权限；自定义角色只提供附加权限，不能单独授予 Dashboard 入口。
- 所有 `/api/admin/*` 先检查当前用户是否具有有效 `admin/teacher` 系统角色，再汇总全部有效角色权限并检查具体权限码。
- `/api/admin/permissions` 是代码权限注册表；`/api/me/permissions` 是当前用户的有效权限投影。两者不能互相替代，也不提供 `/api/admin/me/permissions`。
- 系统必须始终保留至少一名有效管理员。
- 一门课程允许多个教师；教师只能读写已绑定课程的课程结构、作业、提交和学习进度。
- 当前用户权限投影和前端菜单过滤都不是安全边界；每个管理 API 重新检查管理角色、权限码和必要的对象归属。

## 课程与学习

课程访问策略固定为：

- `free`：对所有 active Cookie Session User 开放；当 `email_verification_enabled=true` 时还要求已验证邮箱，关闭时 active 未验证用户也可访问。不生成逐用户资格记录；可记录进度，V1 不提供人工批改。
- `restricted`：必须存在至少一条有效课程访问资格；可提交作业并由课程教师批改。

资格过期或撤销后，用户仍可查看自己的历史提交、评分和反馈，但不能读取受限内容、播放视频或新建提交。进度永久保留，重新获得资格后从原进度继续。

课程允许草稿。发布时至少要求标题、公开简介、一个章节和一个小节。文字小节可以没有视频；如关联视频，媒体状态必须为 `ready`。

已发布课程在服务层冻结：普通 PATCH、软删除、结构新增或教师替换都不能改变公开/学员读取结果。管理员必须先下架，完成修改后再次发布；每次发布保存不可变课程快照，相关变更与审计写入同一事务。当前不支持线上版本与并行编辑草稿同时存在。

小节与作业通过 `lesson_assignment` 维护有序 M:N 关系；发布快照和学员读取以该关系为准。`lesson.assignment_id` 仍是过渡期 legacy 字段，当前管理端课程详情尚未完全迁移，仍会读写它；它不能作为新的学员端真源，管理端收口完成后才能删除。

## 站点内容

V1 仅支持中文，不定义英文内容实体。底层 Paraglide 和现有英文消息暂留，不构成业务多语言承诺。

数据库只接受 `site-config` 和 `home-content` 两个固定内容文档。案例、团队、品牌和社交账号使用各自的结构化实体。不允许任意页面、任意 HTML 模板或自定义组件代码。

每个内容文档保留草稿、当前已发布版本和发布历史。预览仅内部可见；官网只读已发布版本；发布和回滚都使用乐观锁并写入审计。

案例、团队、品牌和社交账号使用 `isActive` 即时公开，不加入内容文档版本体系。团队作品只关联案例。管理写入保存公开图片资产 ID，公开 API 由服务端校验后内联公开 URL；不存在通用公开媒体查询接口。

## 媒体边界

管理媒体与学员附件都经 API 流式落盘、ClamAV/FFprobe 校验和服务端 Bucket 选择。附件先成为本人 pending asset，再在 Submission 事务中绑定；R2 Key 不包含尚未生成的 Submission ID。

Media Worker 是同仓库独立长驻进程，通过 PostgreSQL 租约单并发转码。课程、管理预览和公开案例分别使用 scoped playback token；API 只返回动态 manifest 和短时 R2 地址，不代理视频分片字节。

R2 容量由一次性采集命令写入 PostgreSQL snapshot，再由部署环境的外部 scheduler 周期调用；Dashboard 只读取快照，不在 HTTP 请求中同步扫描对象列表。

## 订单与资格

- 官网不创建课程订单，不提供课程在线支付。
- V1 只允许 Dashboard 手工创建线下课程订单，不做 CSV/Excel 导入。
- 一张订单只对应一个用户、一门课程和一笔金额。
- 创建只产生 `pending`；确认收款是独立高风险操作，在同一事务中把订单更新为 `paid`、生成一条课程访问资格并写审计。
- V1 只允许整单退款。退款只撤销该订单产生的资格，不影响人工赠送或其他订单资格。
- 新资格在当前访问未过期时从现有最晚到期时间顺延，否则从本次生效时间计算。

## 单机约束

V1 接受整机故障时 API、数据库和转码同时不可用。不引入 Redis、BullMQ、Kubernetes、数据库高可用或分布式队列。恢复目标为 `RPO <= 24h`、`RTO <= 4h`。
