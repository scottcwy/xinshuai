# 后端联调准备

> 状态：IMPLEMENTED。本文档只描述已冻结 API 的本地联调方式，不新增 API 契约。

## 边界

联调目标是验证 Dashboard 与后端之间的 Cookie Session、统一响应、权限、课程对象边界、课程订单、课程学习、提交批改和运维读取链路。

Dashboard 必须通过现有 api-client 调用 HTTP API，不直接访问数据库、R2 或 modules。

以下能力不属于当前已实现联调基线：

- `GET /api/me/permissions`、profile、邮箱变更和固定 site-config/home-content Schema 已实现；真实 Cookie Session Smoke 仍需在联调环境执行。邮箱变更成功路径不纳入默认 Smoke，必须使用真实邮件 provider 和一次性验证链接单独验证
- Media Worker、HLS、播放 token、媒体管理查询/修改/删除和附件下载 token
- 公开案例播放 token/manifest
- R2 容量读取 API
- 未在 API.md 冻结的任何字段、状态和权限码

## Dashboard 当前不得调用

以下接口契约已经 `FROZEN`、生产实现仍为 `PLANNED`，Dashboard 不得在实现验收前调用，也不得通过旧路径替代：

- `POST /api/me/lessons/:lessonId/playback-token`
- `GET /api/admin/media-assets`
- `GET/PATCH/DELETE /api/admin/media-assets/:assetId`
- `POST /api/admin/media-assets/:assetId/playback-token`
- `GET /api/admin/media-jobs/:jobId`
- `POST /api/admin/media-jobs/:jobId/retry`
- `POST /api/me/submission-attachments/:attachmentId/download-token`
- `POST /api/admin/submission-attachments/:attachmentId/download-token`
- `GET /api/admin/storage/capacity`
- `GET/POST/PATCH/DELETE /api/admin/portfolio*`
- `GET/POST/PATCH/DELETE /api/admin/team*`
- `GET/POST/PATCH/DELETE /api/admin/brands*`
- `GET/POST/PATCH/DELETE /api/admin/social-accounts*`
- `GET/PATCH/DELETE /api/admin/inquiries*`
- `/api/admin/me/permissions`（明确禁止实现和调用）

`POST /api/admin/media-assets` 的 image 流程和 `POST /api/me/attachments` 已实现，可在配置真实 R2、ClamAV、临时卷和测试账号后联调；视频上传、Media Worker、HLS、播放授权、媒体管理查询/修改/删除、附件下载和容量读取仍为 PLANNED。`POST /api/public/inquiries`、公开案例/团队/品牌/社交账号读取以及对应管理 CRUD 已实现，可在完成真实账号和数据库准备后联调；公开案例播放授权仍为 PLANNED。API.md 未列出的路径一律不得调用。

## 账号准备

账号必须先通过 better-auth 创建。邮箱验证必须走本地邮件 provider 或真实验证链接；seed 脚本不会插入 user、session 或 account，也不会伪造登录态。

至少准备以下账号：

| 环境变量                       | 要求                                          |
| ------------------------------ | --------------------------------------------- |
| INTEGRATION_ADMIN_USER_ID      | active、emailVerified=true、拥有 admin 角色   |
| INTEGRATION_TEACHER_USER_ID    | active、emailVerified=true、拥有 teacher 角色 |
| INTEGRATION_LEARNER_USER_ID    | active、emailVerified=true                    |
| INTEGRATION_UNVERIFIED_USER_ID | active、emailVerified=false                   |

Smoke Test 还需要：

| 环境变量                     | 用途                                 |
| ---------------------------- | ------------------------------------ |
| SMOKE_BASE_URL               | 应用地址，例如 http://localhost:3000 |
| INTEGRATION_ADMIN_EMAIL      | admin 登录邮箱                       |
| INTEGRATION_ADMIN_PASSWORD   | admin 当前密码                       |
| INTEGRATION_LEARNER_EMAIL    | learner 登录邮箱                     |
| INTEGRATION_LEARNER_PASSWORD | learner 密码                         |

Smoke Test 不会输出密码、Cookie 或完整响应内容。

## 本地启动

先启动本地 PostgreSQL，并配置 .env.local：

```sh
DATABASE_PROVIDER=postgres
DATABASE_URL=postgresql://...
AUTH_SECRET=local-integration-secret
VITE_APP_URL=http://localhost:3000
```

执行 Schema 选择、后端测试和数据库初始化：

```sh
DATABASE_PROVIDER=postgres rtk pnpm db:setup
rtk pnpm test:backend
DATABASE_PROVIDER=postgres rtk pnpm exec drizzle-kit check --config=drizzle.config.ts
```

启动应用：

```sh
DATABASE_PROVIDER=postgres rtk pnpm dev
```

## 测试数据

seed 是本地 PostgreSQL 专用的、可重复执行的业务 fixture。默认拒绝 production、非 PostgreSQL 和非本地数据库；必须显式设置 INTEGRATION_SEED_ALLOW=true。

执行：

```sh
INTEGRATION_SEED_ALLOW=true \
INTEGRATION_ADMIN_USER_ID=... \
INTEGRATION_TEACHER_USER_ID=... \
INTEGRATION_LEARNER_USER_ID=... \
INTEGRATION_UNVERIFIED_USER_ID=... \
DATABASE_PROVIDER=postgres rtk pnpm integration:seed
```

seed 会校验账号和角色，然后创建或更新：

- free 和 restricted 已发布课程。
- 章节、小节、restricted 作业和 teacher 绑定。
- 有效、过期、撤销的人工课程访问资格。
- pending、paid、cancelled、refunded 四种课程订单。
- paid 和 refunded 订单对应的资格流水。
- learner 的历史进度、提交和批改记录。
- site-config、home-content 的草稿和已发布版本。
- open/resolved 告警和 seed 审计记录。

固定 fixture ID 会由脚本输出。默认 Smoke Test 使用这些 ID，也可以通过同名 INTEGRATION\_\*\_ID 环境变量覆盖。

seed 不删除历史数据，不重置身份，不写入 session，不调用任何旧 API。

## Smoke Test

执行：

```sh
SMOKE_BASE_URL=http://localhost:3000 \
INTEGRATION_ADMIN_EMAIL=... \
INTEGRATION_ADMIN_PASSWORD=... \
INTEGRATION_LEARNER_EMAIL=... \
INTEGRATION_LEARNER_PASSWORD=... \
rtk pnpm integration:smoke
```

Smoke Test 使用 better-auth 登录返回的 Cookie，并在每次请求中保留 credentials: include。不会发送 Authorization Bearer。

默认 Smoke 成功路径（Smoke 会校验成功 envelope；带分页的路径还会校验 `data.items`、`data.total`、`data.page`、`data.pageSize`）：

- GET /health/live
- GET /health/ready
- GET /api/admin/permissions
- GET /api/admin/roles
- GET /api/admin/users
- GET /api/admin/courses
- GET /api/admin/courses/:courseId
- GET /api/admin/courses/:courseId/teachers
- GET /api/admin/courses/:courseId/chapters
- GET /api/admin/chapters/:chapterId/lessons
- GET /api/admin/courses/:courseId/access-grants
- GET /api/admin/course-orders
- GET /api/admin/assignments
- GET /api/admin/assignments/:assignmentId/submissions
- GET /api/admin/submissions/:submissionId/reviews
- GET /api/admin/site-content/site-config
- GET /api/admin/site-content/home-content
- GET /api/admin/audit-logs
- GET /api/admin/alerts
- GET /api/admin/exports/audit-logs.csv
- GET /api/me/permissions (admin + learner)
- GET /api/me/profile (admin + learner)
- GET /api/admin/users/:userId (resolved from /api/me/profile)
- GET /api/admin/roles/:roleId/permissions (resolved from /api/admin/roles)
- GET /api/admin/site-content/site-config/preview
- GET /api/admin/site-content/site-config/versions
- GET /api/admin/site-content/home-content/preview
- GET /api/admin/site-content/home-content/versions
- GET /api/public/courses (no Cookie)
- GET /api/public/courses/:courseId (no Cookie)
- GET /api/public/site-config (no Cookie)
- GET /api/public/home-content (no Cookie)
- `POST /api/me/email-change`（已实现；需手工验证真实投递、当前密码和验证链接消费）
- GET /api/me/courses
- GET /api/me/courses/:courseId
- GET /api/me/lessons/:lessonId
- GET /api/me/courses/:courseId/progress
- GET /api/me/assignments/:assignmentId/submissions
- GET /api/me/course-access-grants

无副作用错误路径：

| 场景                              | 预期 |
| --------------------------------- | ---- |
| 未带 Cookie 读取 admin 权限       | 401  |
| learner 读取 admin 权限           | 403  |
| learner 读取不存在课程            | 404  |
| 公开读取不存在课程（无 Cookie）   | 404  |
| admin 创建空标题课程              | 400  |
| learner 使用错误 Origin 写进度    | 403  |
| 取消 paid 订单                    | 409  |
| 使用错误 currentPassword 确认订单 | 403  |

高风险操作的真实成功联调必须在确认当前密码和测试订单后单独进行，不由默认 Smoke Test 自动确认、退款或撤销。
课程发布由 seed 在事务外调用现有 `publishCourse` 完成并校验；默认 Smoke 不重复发布已发布课程，避免产生无意义审计写入。

邮箱变更的手工联调必须使用已验证 learner 的 Cookie Session、与 `SMOKE_BASE_URL` 同源的 `Origin` 和当次当前密码。成功请求返回 `202` 与 `{ status: "pending" }`，只有邮件实际投递成功才会保留 pending；邮件 provider 不可用时应返回 `503 EMAIL_DELIVERY_UNAVAILABLE`。点击新邮箱收到的 better-auth `/api/auth/verify-email` 链接后，旧邮箱继续登录的窗口才会关闭；验证成功会撤销该用户全部 Session，重复链接返回 `400 EMAIL_CHANGE_LINK_INVALID`。Smoke 不打印邮箱完整值、密码、Cookie 或 token。

## 联调矩阵

| 领域         | 可联调事实                                                               | 主要阻塞                                                             |
| ------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Auth         | better-auth Cookie、邮箱验证、邮箱变更、401                              | 真实邮件 provider 和验证链接必须可用                                 |
| RBAC         | roles、permissions、admin/teacher、course_teacher、`/api/me/permissions` | 契约测试已通过，真实 Cookie Session Smoke 需在联调环境执行           |
| Courses      | courses、chapters、lessons、assignments、publish                         | 课程详情筛选字段仍按 API.md                                          |
| Grants       | grant 流水、来源、生效区间、撤销                                         | 不使用标签鉴权                                                       |
| Orders       | pending、paid、cancelled、refunded、幂等冲突                             | 只使用 course_order                                                  |
| Media        | image 上传、本人附件上传                                                 | 真实 R2/ClamAV Smoke 待联调；视频、Worker、HLS、播放和下载仍 PLANNED |
| Learning     | me courses、lesson、progress、历史进度                                   | playback-token 契约已冻结，实现仍 PLANNED                            |
| Submissions  | 本人提交、历史读取、管理员查看和批改                                     | 附件上传已实现；下载 token 契约已冻结，实现仍 PLANNED                |
| Site content | draft、preview、publish、versions、rollback、结构化公开内容、商务留言    | 固定 Schema 与结构化资源已实现；公开案例播放仍 PLANNED               |
| Operations   | audit、alerts、CSV                                                       | R2 容量快照与读取契约已冻结，实现仍 PLANNED                          |

## 前端请求约定

- 成功响应使用 code=0、message=ok、data。
- 失败响应使用稳定字符串 code、message 和 data=null。
- 分页字段位于 data.items、data.total、data.page、data.pageSize。
- 写请求必须携带与应用地址匹配的 Origin。
- 高风险操作必须每次提交 currentPassword，不能复用上一次验证。
- 401 重新登录，403 显示无权访问，404 显示资源不存在，409 保留冲突对象并允许重新加载。
- 不使用 data.list、Bearer、旧 /api/user/\* 或旧管理路径。

## 验证记录

当前后端分支已包含身份/RBAC、邮箱变更和联调资产切片；本轮已完成以下静态/构建验收：

- `rtk pnpm test:backend`：240/240 通过（含冻结 API 矩阵）。
- `DATABASE_PROVIDER=postgres rtk pnpm build`：通过。
- `DATABASE_PROVIDER=postgres rtk pnpm db:setup`：通过，schema 对齐 PostgreSQL。
- `DATABASE_PROVIDER=postgres rtk pnpm exec drizzle-kit check --config=drizzle.config.ts`：通过。
- `rtk pnpm exec tsc --noEmit --pretty false`：仅报告既有前端文件错误。
- `rtk git diff --check` 和新增文件 Prettier check：通过。

冻结 API 矩阵结果以 `rtk pnpm test:backend` 的当前输出为准；矩阵检查按 method + path 区分同一 route 文件上的不同 HTTP 方法。image/attachment 上传入口已经从 PLANNED 列表移除，Smoke 脚本语法和 integration preflight 契约测试通过。

`integration:seed` 和 `integration:smoke` 尚未完成真实运行，因为当前工作树没有 `.env.local`、`DATABASE_URL`、本地 PostgreSQL 实例或四个已由 better-auth 创建的测试账号。seed 会在缺少显式 `INTEGRATION_SEED_ALLOW=true`、账号 ID 或数据库连接时拒绝执行，不会伪造用户、session、account 或管理员 Cookie。

本轮安全拒绝检查的真实输出为：seed 在 `INTEGRATION_SEED_ALLOW=true DATABASE_PROVIDER=postgres` 但没有 `DATABASE_URL` 时报告 `DATABASE_URL is required`；Smoke 在没有 `SMOKE_BASE_URL` 时报告 `SMOKE_BASE_URL is required`。这两个失败都发生在写库/发 HTTP 请求之前。

真实联调前必须先补齐账号、验证邮件和本地 PostgreSQL，再按本文命令运行 seed、启动应用和 Smoke；真实 Smoke 结果应追加到本节，不得把静态测试结果冒充 HTTP 运行时验证。

## 已知基线

全量 TypeScript 当前仍会报告既有前端文件：

- src/blocks/staraigc/about-page.tsx
- src/blocks/staraigc/portfolio-page.tsx
- src/routes/dev/orb.tsx

这三个文件不属于后端联调准备范围。
