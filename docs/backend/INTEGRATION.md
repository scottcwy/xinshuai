# 后端联调准备

> 状态：IMPLEMENTED。本文档只描述已冻结 API 的本地联调方式，不新增 API 契约。

## 边界

联调目标是验证 Dashboard 与后端之间的 Cookie Session、统一响应、权限、课程对象边界、课程订单、课程学习、提交批改、媒体授权和运维读取链路。

Dashboard 必须通过现有 api-client 调用 HTTP API，不直接访问数据库、R2 或 modules。

以下能力不属于当前已实现联调基线：

- `GET /api/me/permissions`、profile、邮箱变更和固定 site-config/home-content Schema 已实现；真实 Cookie Session Smoke 仍需在联调环境执行。邮箱变更成功路径不纳入默认 Smoke，必须使用真实邮件 provider 和一次性验证链接单独验证。
- 未在 API.md 冻结的任何字段、状态和权限码。

## Dashboard 当前不得调用

以下能力禁止 Dashboard 调用：

- `/api/admin/me/permissions`（明确禁止实现和调用）。
- API.md 未冻结的任何路径、字段、状态或权限码。

其余已冻结接口均已具备后端实现，可以在完成真实账号、PostgreSQL 和外部依赖配置后联调。媒体上传仍必须经过 ClamAV、临时卷和 R2 的 fail-closed 检查；视频播放、附件下载和容量读取可通过本文的可选媒体 Smoke 验证。

## 账号准备

账号必须先通过 better-auth 创建。需要验证时，邮箱验证必须走本地邮件 provider 或真实验证链接；seed 脚本不会插入 user、session 或 account，也不会伪造登录态。

邮箱验证策略唯一来源为现有 `email_verification_enabled` Setting：数据库 Settings 优先于 `EMAIL_VERIFICATION_ENABLED` 环境变量，未配置时默认 `true`。策略开启时，admin、teacher、learner 必须真实验证邮箱；策略关闭时，三者只需 active，`emailVerified=false` 仍保持真实并可参与本地 seed。`INTEGRATION_UNVERIFIED_USER_ID` 无论策略如何都必须保持 `emailVerified=false`。

至少准备以下账号：

| 环境变量                       | 要求                                                          |
| ------------------------------ | ------------------------------------------------------------- |
| INTEGRATION_ADMIN_USER_ID      | 策略开启时 emailVerified=true；始终 active、拥有 admin 角色   |
| INTEGRATION_TEACHER_USER_ID    | 策略开启时 emailVerified=true；始终 active、拥有 teacher 角色 |
| INTEGRATION_LEARNER_USER_ID    | 策略开启时 emailVerified=true；始终 active                    |
| INTEGRATION_UNVERIFIED_USER_ID | active、emailVerified=false                                   |

Smoke Test 还需要：

| 环境变量                       | 用途                                 |
| ------------------------------ | ------------------------------------ |
| SMOKE_BASE_URL                 | 应用地址，例如 http://localhost:3000 |
| INTEGRATION_ADMIN_EMAIL        | admin 登录邮箱                       |
| INTEGRATION_ADMIN_PASSWORD     | admin 当前密码                       |
| INTEGRATION_LEARNER_EMAIL      | learner 登录邮箱                     |
| INTEGRATION_LEARNER_PASSWORD   | learner 密码                         |
| INTEGRATION_TEACHER_A_EMAIL    | 教师 A 登录邮箱                      |
| INTEGRATION_TEACHER_A_PASSWORD | 教师 A 当前密码                      |
| INTEGRATION_TEACHER_B_EMAIL    | 教师 B 登录邮箱                      |
| INTEGRATION_TEACHER_B_PASSWORD | 教师 B 当前密码                      |

Smoke Test 不会输出密码、Cookie 或完整响应内容。

## 本地启动

应用联调使用 `.env.local` 中的独立应用配置；不要把 `.env.local`、`.env.development`
或宿主机 `DATABASE_URL` 用作 Docker prodlike 配置。

应用联调（不用于后端 Docker 测试）使用独立的 `.env` 配置：

```sh
DATABASE_PROVIDER=postgres
DATABASE_URL=postgresql://...
AUTH_SECRET=local-integration-secret
EMAIL_VERIFICATION_ENABLED=false
VITE_APP_URL=http://localhost:3000
```

执行后端 Docker 测试和数据库 Schema 检查：

```sh
rtk pnpm test:backend
DATABASE_PROVIDER=postgres rtk pnpm db:setup
DATABASE_PROVIDER=postgres rtk pnpm exec drizzle-kit check --config=drizzle.config.ts
```

`pnpm test:backend` 固定使用 `desktop-linux` 上 `staraigc-prodlike` Compose 项目的
`postgres` 服务，并连接持久的 `staraigc_backend_test` 数据库；它不会连接应用的
`staraigc` 数据库、Fuguang 数据库或宿主机 `127.0.0.1:5432`。测试在固定的 Compose
`migrate` 工具服务中执行，数据库目标来自 `deploy/backend-test.env.example` 的
`BACKEND_TEST_DATABASE_URL`，连接凭据来自同一份显式 Compose 环境文件；不读取或继承通用
`DATABASE_URL`。如果该固定数据库尚未创建，runner 只创建这个明确命名的测试数据库，不删除
数据库本身或 PostgreSQL 数据卷；每次运行前只重置该测试库的 `public` 和 `drizzle` schema，
再重新执行迁移。因此测试库中的业务数据是可重建的，不能放入应用或生产数据。后端测试文件
按文件串行执行，每个测试容器执行完自动移除，避免测试之间并发争用或残留容器。
`pnpm test` 的通用门禁不收集 `inquiry-concurrency.test.mjs` 和
`site-content-concurrency.test.mjs`；这两个真实 PostgreSQL 并发套件只能由
`pnpm test:backend` 在上述独立测试库中执行，错误入口会直接失败而不是跳过。

测试目标是本地固定配置，不支持通过环境变量替换。需要变更测试目标时，必须先修改并审查
`deploy/backend-test.env.example` 和 runner 的固定校验，不能在命令行临时覆盖。

启动应用：

```sh
DATABASE_PROVIDER=postgres rtk pnpm dev
```

媒体 Worker 和容量采集是独立进程，按需分别启动。`worker:media` 是长驻进程，并内建每日作业会话及软删除媒体对象清理；`storage:capacity` 当前是一次性采集命令，生产环境必须由已审核的外部 scheduler 调用：

```sh
DATABASE_PROVIDER=postgres rtk pnpm worker:media
DATABASE_PROVIDER=postgres rtk pnpm storage:capacity
```

真实媒体联调还需要 `.env.local` 中配置 `R2_PUBLIC_*`、`R2_PRIVATE_*`、`R2_BACKUP_*`、`COS_BUCKET`、`COS_REGION`、`COS_SECRET_ID`、`COS_SECRET_KEY`、`MEDIA_PLAYBACK_SECRET`、`MEDIA_CLAMAV_HOST`、`MEDIA_CLAMAV_PORT`、`MEDIA_TEMP_DIR`、`MEDIA_FFMPEG_PATH` 和 `MEDIA_FFPROBE_PATH`。生产默认使用 COS，`COS_BUCKET` 必须与 `R2_PRIVATE_BUCKET` 相同；凭据只存在服务端环境，不写入源码或日志。R2 三个 Bucket 必须相互隔离；ClamAV、FFprobe、COS STS 或 R2 不可用时接口应返回契约规定的 503，而不是创建可用资产。

本地视频联调可以临时设置 `ASSIGNMENT_VIDEO_UPLOAD_PROVIDER=minio`。此模式只替换视频授权阶段：服务端使用 `R2_PRIVATE_BUCKET`、`R2_PRIVATE_ENDPOINT`、`R2_PRIVATE_ACCESS_KEY`、`R2_PRIVATE_SECRET_KEY` 和 `R2_PRIVATE_REGION` 生成短时 S3 预签名 PUT URL，浏览器不接触 MinIO 根密钥；视频确认、取消、HEAD 校验、媒体访问和版本绑定仍复用既有作业媒体链路。MinIO 的 Bucket CORS 必须允许本地应用源的 `PUT`、`HEAD`、`GET`、`DELETE` 以及 `Content-Type`、`Origin`、`X-Amz-*` 请求头。测试结束后删除该变量或恢复为 `cos`，不要把本地 MinIO 地址和凭据带入生产环境。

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

seed 不会因关闭邮箱验证而修改任何用户的 `emailVerified`；它只根据当前策略调整 admin、teacher、learner 的验证门禁。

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

production-readiness 还必须设置
`INTEGRATION_TEACHER_ISOLATION_SMOKE=true`，并注入教师 A/B 的 Cookie 登录凭据和以下
专用 fixture。教师 A 只绑定课程 A，教师 B 只绑定课程 B；两组提交和私有视频资产也
必须分别属于对应课程：

| 环境变量                                                                        | 用途                                 |
| ------------------------------------------------------------------------------- | ------------------------------------ |
| `INTEGRATION_TEACHER_A_COURSE_ID` / `INTEGRATION_TEACHER_B_COURSE_ID`           | 两门隔离课程                         |
| `INTEGRATION_TEACHER_A_SUBMISSION_ID` / `INTEGRATION_TEACHER_B_SUBMISSION_ID`   | 两组课程提交                         |
| `INTEGRATION_TEACHER_A_MEDIA_ASSET_ID` / `INTEGRATION_TEACHER_B_MEDIA_ASSET_ID` | 两组 private-business ready 视频资产 |

该门禁使用现有 `/api/admin/*` 管理接口和 Cookie Session：先验证每名教师可以读取
自己的课程、提交和私有媒体，再双向验证未绑定课程和他人提交为 `403`，无权私有媒体
沿用管理媒体授权的 `404`。凭据、Cookie、完整响应和媒体 token 都不会输出。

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
| teacher 读取未绑定课程            | 403  |
| teacher 读取他人提交              | 403  |
| teacher 读取无权私有媒体          | 404  |
| 公开读取不存在课程（无 Cookie）   | 404  |
| admin 创建空标题课程              | 400  |
| learner 使用错误 Origin 写进度    | 403  |
| 取消 paid 订单                    | 409  |
| 使用错误 currentPassword 确认订单 | 403  |

高风险操作的真实成功联调必须在确认当前密码和测试订单后单独进行，不由默认 Smoke Test 自动确认、退款或撤销。
课程发布由 seed 在事务外调用现有 `publishCourse` 完成并校验；默认 Smoke 不重复发布已发布课程，避免产生无意义审计写入。

邮箱变更的手工联调必须使用已验证 learner 的 Cookie Session、与 `SMOKE_BASE_URL` 同源的 `Origin` 和当次当前密码。成功请求返回 `202` 与 `{ status: "pending" }`，只有邮件实际投递成功才会保留 pending；邮件 provider 不可用时应返回 `503 EMAIL_DELIVERY_UNAVAILABLE`。点击新邮箱收到的 better-auth `/api/auth/verify-email` 链接后，旧邮箱继续登录的窗口才会关闭；验证成功会撤销该用户全部 Session，重复链接返回 `400 EMAIL_CHANGE_LINK_INVALID`。Smoke 不打印邮箱完整值、密码、Cookie 或 token。

媒体 Smoke 为显式可选项，不会在未配置媒体 fixture 时伪造资产或跳过失败：

```sh
INTEGRATION_MEDIA_SMOKE=true \
INTEGRATION_VIDEO_ASSET_ID=... \
INTEGRATION_SUBMISSION_ATTACHMENT_ID=... \
INTEGRATION_PORTFOLIO_CASE_ID=... \
SMOKE_BASE_URL=http://localhost:3000 \
INTEGRATION_ADMIN_EMAIL=... \
INTEGRATION_ADMIN_PASSWORD=... \
INTEGRATION_LEARNER_EMAIL=... \
INTEGRATION_LEARNER_PASSWORD=... \
rtk pnpm integration:smoke
```

该模式验证管理员媒体列表、管理员视频播放 token 与 manifest、学员课程播放 token 与 manifest、管理员提交附件下载 token；提供 `INTEGRATION_PORTFOLIO_CASE_ID` 时追加公开案例播放。当前 Smoke 不覆盖学员作业版本附件 access 和学员提交附件 download-token，二者需要使用真实课程版本、资格和历史提交 fixture 按 API.md 单独验证。媒体上传本身需要使用真实 multipart 文件和 `Idempotency-Key`，不由默认 Smoke 自动制造大文件或感染样本，应单独按 API.md 做一次手工验证。

## 联调矩阵

| 领域         | 可联调事实                                                                      | 主要阻塞                                                                                                         |
| ------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Auth         | better-auth Cookie、可选邮箱验证、邮箱变更、401                                 | 开启策略或邮箱变更时，真实邮件 provider 和验证链接必须可用                                                       |
| RBAC         | roles、permissions、admin/teacher、course_teacher、`/api/me/permissions`        | 契约测试已通过，真实 Cookie Session Smoke 需在联调环境执行                                                       |
| Courses      | courses、chapters、lessons、assignments、publish；小节 M:N 绑定接口             | 课程详情 UI 仍写 legacy `assignmentId`；作业发布不推进课程快照，跨课程快照校验和课程作业列表重复语义仍需回归验证 |
| Grants       | grant 流水、来源、生效区间、撤销                                                | 不使用标签鉴权                                                                                                   |
| Orders       | pending、paid、cancelled、refunded、幂等冲突                                    | 只使用 course_order                                                                                              |
| Media        | image/video 上传、Worker、媒体管理、HLS、播放、附件下载                         | 真实对象存储/ClamAV/FFmpeg 需在联调环境执行                                                                      |
| Learning     | me courses、lesson、progress、历史进度、播放 token                              | 真实课程媒体 fixture 和 Cookie Session 需在联调环境执行                                                          |
| Submissions  | 本人提交、历史读取、管理员查看和批改、附件上传/下载                             | 真实附件 fixture 和 R2 需在联调环境执行                                                                          |
| Site content | draft、preview、publish、versions、rollback、结构化公开内容、商务留言、公开播放 | 真实账号、Turnstile 和公开媒体 fixture 需在联调环境执行                                                          |
| Operations   | audit、alerts、CSV、内部对象存储容量采集                                        | 生产定时调度和恢复演练仍属于部署环境                                                                             |

## 前端请求约定

- 成功响应使用 code=0、message=ok、data。
- 失败响应使用稳定字符串 code、message 和 data=null。
- 分页字段位于 data.items、data.total、data.page、data.pageSize。
- 写请求必须携带与应用地址匹配的 Origin。
- 高风险操作必须每次提交 currentPassword，不能复用上一次验证。
- 401 重新登录，403 显示无权访问，404 显示资源不存在，409 保留冲突对象并允许重新加载。
- 不使用 data.list、Bearer、旧 /api/user/\* 或旧管理路径。

## 验证记录

以下命令是联调前的静态门禁；具体通过数量不在本文固化，避免下一轮代码变化后继续传播旧快照：

```sh
rtk pnpm test:backend
DATABASE_PROVIDER=postgres rtk pnpm build
DATABASE_PROVIDER=postgres rtk pnpm db:setup
DATABASE_PROVIDER=postgres rtk pnpm exec drizzle-kit check --config=drizzle.config.ts
rtk pnpm typecheck
rtk git diff --check
```

冻结 API 矩阵按 method + path 读取 `docs/backend/API.md`；文档标为 `IMPLEMENTED/VERIFIED` 的端点必须存在对应 route，文档标为 `PLANNED` 的端点不得提前出现。媒体管理、播放、附件下载和容量读取已从 PLANNED 移除，但真实 R2、ClamAV、FFmpeg、Cookie Session 和外部 scheduler 仍需独立环境证据。

`integration:seed` 和 `integration:smoke` 不是静态门禁。它们需要可用的 `DATABASE_URL`、本地 PostgreSQL、真实 better-auth 账号、邮件 provider 和 `SMOKE_BASE_URL`；缺少这些输入时必须在写库或发 HTTP 请求前失败，不得伪造用户、Session 或通过测试。

真实联调结果应在执行后追加带日期、环境和 fixture 范围的记录；没有真实运行证据时，不得把静态测试结果写成 Cookie、R2、ClamAV 或生产调度已验证。
