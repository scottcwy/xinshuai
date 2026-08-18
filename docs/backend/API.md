# 后端 API 规格

> 本文档是 Dashboard、`/learn` 和公开官网之间的唯一 API 契约。未标记实现状态的目标接口默认为 `REQUIRED / PLANNED`。

## 通用契约

### 阶段 0 状态：`VERIFIED`

- 统一成功/失败 envelope、稳定字符串错误码和 HTTP 状态映射已实现。
- 分页输出已固定为 `{ items, total, page, pageSize }`，默认 `page=1/pageSize=20`，最大 `pageSize=100`。
- `/api/auth/token`、`/api/config/public`、`/api/user/*` 和权限码写 API 已移除。
- 写请求 Origin 校验工具和后端契约测试已建立；阶段 1 的身份与 RBAC 写路由已接入。

### 阶段 1 状态：`VERIFIED`

- better-auth 邮箱认证是否强制验证由 `email_verification_enabled` 统一策略决定，注册不再依赖邀请码；管理 API 始终只接受 active 的 Cookie Session 和真实 RBAC 角色/权限。策略开启时管理 API 还要求 `emailVerified=true`，策略关闭时 active 未验证用户也可使用其授权 API；`emailVerified` 字段始终保持真实状态（管理员通过 `POST /api/admin/users` 背书的例外见“认证与用户”章节）。
- `admin/teacher` 由初始化代码注册，权限码来自代码注册表，`/api/admin/permissions` 只读。
- 角色权限映射和用户角色映射均为事务操作；影响用户的 Session 会撤销，最后一名有效管理员受保护。
- 高风险 RBAC 写操作校验当次 `currentPassword` 和 Origin；错误码使用统一 HTTP 状态映射。
- `course_teacher` Schema、教师绑定 API 和课程对象级权限 service 已实现；课程结构管理子切片已实现，课程发布已接入 `media_asset` 的 ready 状态校验。
- 当前用户资料、邮箱变更、有效权限读取、完整用户读取/状态管理和角色权限读取已实现；身份/RBAC 关键路径已通过后端契约测试，真实邮件投递仍依赖联调环境配置。

### 命名空间

- `/api/admin/*`：`admin` 或有对应权限的 `teacher` 调用。
- `/api/me/*`：已登录用户只读写自己的数据。
- `/api/public/*`：无需登录的已发布公开数据。
- `/api/auth/*`：better-auth 认证与 Session。

不提供 API 版本号、Bearer 兼容、旧后台路径或 `data.list` 分页。

### 认证和 HTTP

- 官方前端统一使用 better-auth Cookie Session。
- 未认证返回 HTTP `401`，无权限返回 `403`，不存在返回 `404`，版本冲突返回 `409`，参数错误返回 `400` 或 `422`。
- 未知 `/api/*` 路径统一返回 HTTP `404 NOT_FOUND` JSON envelope；已知 API 路径使用不支持的 HTTP 方法时返回 HTTP `405 METHOD_NOT_ALLOWED` JSON envelope，并携带 `Allow` 响应头。API 错误不得退回 HTML-only 框架错误或 HTTP `500`。
- 高风险操作请求必须携带当次验证的当前密码，不复用上一次验证结果。

### 响应

成功：

```json
{ "code": 0, "message": "ok", "data": {} }
```

失败：

```json
{
  "code": "VALIDATION_ERROR",
  "message": "标题不能为空",
  "data": null
}
```

`code` 成功时固定为数字 `0`，失败时为稳定字符串错误码。错误响应必须同时使用正确 HTTP 状态码。

分页：

```json
{
  "code": 0,
  "message": "ok",
  "data": { "items": [], "total": 0, "page": 1, "pageSize": 20 }
}
```

- 默认 `page=1`、`pageSize=20`，普通列表 `pageSize <= 100`。
- 日期使用 ISO 8601 UTC，前端按中国时区显示。
- 列表必须稳定排序，业务排序字段后追加 `id`。
- 搜索、筛选和排序字段使用服务端白名单。

## 认证与用户

better-auth 负责邮箱注册、可配置的邮箱验证、登录、退出、密码重置和 Session。V1 不使用邀请码门槛，不提供自助注销。

当前身份补齐切片状态：`FROZEN / IMPLEMENTED`。以下 `/api/me/*` 接口统一要求 active 的 better-auth Cookie Session；当 `email_verification_enabled=true` 时同时要求 `emailVerified=true`，关闭时 active 未验证用户也可访问授权 API。认证失败统一返回 `401 UNAUTHORIZED`；邮箱验证策略关闭不改变 `emailVerified` 的真实字段。例外（管理员背书）：管理员通过 `POST /api/admin/users` 创建的账号 `emailVerified` 直接置 `true`，属于管理员身份授予而非伪造；该次授予必须写入 `user.created` 审计（`after` 记录 `emailVerified: true` 与 `emailHash`）。

### 当前用户资料

- `GET /api/me/profile` 返回 `id, name, email, emailVerified, image, createdAt, updatedAt`。不返回 `isActive, utmSource, ip, locale, roles, permissions`。
- `PATCH /api/me/profile` 请求体只接受 `{ name }`，必须显式包含 `name`，空对象不能成功。服务端 trim 后长度为 `1..100`，允许中文、英文、空格和常见符号，拒绝纯空白、控制字符和 HTML 标签；非法输入返回 `400 PROFILE_NAME_INVALID`。成功返回与 GET 相同的资料对象。
- PATCH 要求同源 Origin。名称真实变化时写 `profile.update` 审计；无变化时返回 HTTP `200` 当前资料，不重复写业务审计。
- `image` 本轮只读；在头像上传与媒体资产来源冻结前，不接受本人修改。邮箱只能走邮箱变更流程。

### 当前用户邮箱变更

当前邮箱变更切片状态：`FROZEN / IMPLEMENTED`。

`POST /api/me/email-change` 请求体固定为 `{ newEmail, currentPassword }`，要求同源 Origin 和当次密码校验。`newEmail` 与当前邮箱相同返回 `400 EMAIL_CHANGE_INVALID`。服务端只向新邮箱发送验证链接；验证完成前旧邮箱继续作为登录标识。

- 邮件发送成功返回 HTTP `202`：`{ "status": "pending" }`。
- 目标邮箱已占用时，为防止邮箱枚举，同样返回 HTTP `202` 和相同 data；不发送邮件、不创建可消费 pending，只写脱敏安全审计。
- 邮件发送失败返回 `503 EMAIL_DELIVERY_UNAVAILABLE`，不保留可消费 pending，但本次仍计入限流并写脱敏安全审计，不得返回 202 假装已发送。
- 同一用户 60 秒最多发起 1 次、滚动 1 小时最多 5 次；可用、已占用和发送失败都计入尝试次数。超限返回 `429 EMAIL_CHANGE_RATE_LIMITED`。V1 使用 PostgreSQL 的审计/verification 时间记录判定，不引入 Redis。
- pending 复用 better-auth `verification` 表和 `/api/auth/verify-email` 原生签名 token，不新增第二套验证路由或自制 token。TTL 固定为 1 小时；新请求原子替换旧请求，只有最后一次请求有效。
- 验证成功时一次性消费 pending、原子切换邮箱、写 `email_change.completed` 审计并撤销该用户全部 Session，包括发起请求的当前 Session。验证页显示“邮箱已更新，请使用新邮箱重新登录”。
- 过期、被替换或已经消费的链接统一返回稳定的 `EMAIL_CHANGE_LINK_INVALID` 语义，不泄露具体失效原因。
- 审计事件为 `email_change.requested` 和 `email_change.completed`；邮箱只记录掩码或哈希，不记录 currentPassword、验证 token、Cookie 或完整请求体。

管理员不具有直接修改用户邮箱或查看待更换邮箱的能力。V1 不提供 `/api/admin/users/:userId/email-reset`：邮箱可用时走本人邮箱变更，忘记密码走 better-auth password reset，失去当前邮箱时不提供管理员绕过验证的人工恢复通道。

### 管理用户

以下接口先通过管理角色门禁，再按权限码鉴权：用户读取要求 `users.read`，创建与状态修改要求 `users.write`。

- `GET /api/admin/users` 支持 `page, pageSize, search, isActive, emailVerified, roleId`。`search` trim 后最大 100 字符且只匹配 name/email；排序固定为 `createdAt DESC, id DESC`，V1 不开放客户端排序。后端必须先分页用户，再用第二条批量查询加载本页角色，禁止逐用户 N+1。
- `GET /api/admin/users/:userId` 返回单个用户详情。
- 列表项和详情字段固定为 `id, name, email, emailVerified, isActive, image, createdAt, updatedAt, roles`。`roles` 只包含有效角色的 `roleId, roleName, roleTitle, expiresAt`；不返回密码、Session、IP、UTM、locale、tags、订单或资格聚合。
- `PATCH /api/admin/users/:userId/status` 请求体固定为 `{ isActive, currentPassword }`，要求同源 Origin 和操作人当次密码。不存在返回 `404 USER_NOT_FOUND`，非法请求返回 `400 USER_STATUS_INVALID`。
- `POST /api/admin/users` 创建普通学员账号（账号=邮箱）：请求体固定为 `{ name, email, password, currentPassword }`，均必填。门禁顺序：`users.write` 权限 → 同源 Origin → 操作人维度限流 `admin:user-create:{actorId}`（10 次/小时，成功与失败均计数、不重置）→ 当次当前密码。校验：`name` 复用个人资料名称规则（trim 后 1–100 字符，拒绝纯空白/控制字符/HTML 标签）；`email` 合法且 trim 后 ≤254 字符；`password` ≥8 字符。成功返回 HTTP `200` 与列表项一致的 `AdminUser` 字段 `{ id, name, email, emailVerified, isActive, image, createdAt, updatedAt, roles: [] }`，**不含密码**；新账号 `emailVerified=true`、`isActive=true`、无角色。失败：未登录/未验证返回 `401 UNAUTHORIZED`，无权限返回 `403 FORBIDDEN`，来源校验失败返回 `403 CSRF_ORIGIN_MISMATCH`，当前密码错误返回 `403 INVALID_PASSWORD`，空当前密码返回 `400 PASSWORD_REQUIRED`，请求体/名称/密码/邮箱非法返回 `400 VALIDATION_ERROR`，邮箱已存在返回 `409 EMAIL_EXISTS`，超限返回 `429 RATE_LIMITED`。写入 `user` + `account`（`providerId='credential'`，密码用 better-auth/crypto 哈希）与 `user.created` 审计在同一事务内完成，不产生部分写入；响应、审计与日志均不出现明文密码。
- 操作人不能把自己的 `isActive` 改为 false；任何操作都不能让系统失去最后一名 active + verified + admin 用户，分别返回 `409 SELF_DEACTIVATION_FORBIDDEN` 和 `409 LAST_ADMIN_REQUIRED`。
- 状态真实变化时，必须在一个事务中完成 `user.isActive` 更新、目标用户全部 Session 撤销和 `user.status_changed` 审计。重新启用不创建 Session，用户必须重新登录。目标状态与当前状态相同时返回 HTTP `200` 当前用户详情，不撤销 Session，也不重复写状态变更审计。
- 最后一名管理员检查必须在事务内按稳定顺序 `SELECT ... FOR UPDATE` 锁定所有有效 admin 角色映射及对应用户，重新计算后再执行状态更新；不得使用进程内锁或 Redis。

禁用用户不删除订单、资格、进度、提交或审计。

## 角色与权限

- 所有 `/api/admin/*` 先要求当前用户拥有 active 的 `admin` 或 `teacher` 系统角色，再汇总其全部有效角色权限码并检查接口所需权限。自定义角色只能作为附加权限包；普通 User 即使被错误分配自定义角色，也不能进入后台。
- `GET /api/admin/roles`
- `POST /api/admin/roles`：只创建自定义角色。
- `PATCH /api/admin/roles/:roleId`
- `DELETE /api/admin/roles/:roleId`：不得删除 `admin/teacher` 内置角色。
- `GET /api/admin/permissions`：返回代码权限注册表，只读；它不表示当前用户拥有哪些权限。
- `GET /api/admin/roles/:roleId/permissions`：要求 `roles.read`，返回 `{ roleId, permissionIds: string[] }`。只返回代码注册表中仍有效的权限 ID，按 permission code ASC 稳定排序；角色不存在返回 `404 ROLE_NOT_FOUND`。
- `PUT /api/admin/roles/:roleId/permissions`
- `PUT /api/admin/users/:userId/roles`

`PUT /api/admin/roles/:roleId/permissions` 请求体为 `{ permissionIds, currentPassword }`；`PUT /api/admin/users/:userId/roles` 请求体为 `{ roleIds, expectedRoleIds?, currentPassword }`。`expectedRoleIds` 是打开编辑表单时记录的有效角色 ID 集合；服务端在同一事务中锁定目标用户并比较当前有效角色集合，若已被其他操作修改则返回 `409 VERSION_CONFLICT`，避免陈旧表单覆盖其他管理员的授权。兼容旧客户端可省略该字段，省略时保持完整替换语义。角色删除、权限映射和用户角色替换都在服务层执行，不能由 Dashboard 绕过。V1 的角色权限 PUT 在事务内使用 last-write-wins 完整替换集合，撤销受影响用户 Session，并记录 `role.permissions_changed` 的 before/after 审计；Dashboard 成功后必须重新 GET，不新增 role version 字段。

角色创建、修改和删除分别记录 `role.created`、`role.updated`、`role.deleted`；用户角色集合真实变化记录 `user.roles_changed`。审计只包含角色字段或角色 ID 集合等安全 before/after 数据；无状态变化的重复请求不重复写业务审计。

`admin/teacher` 的权限集合由代码注册并在初始化时同步，不能通过 API 修改；对系统角色执行权限 PUT 返回 `409 SYSTEM_ROLE_IMMUTABLE`。需要给教师额外权限时，为用户附加自定义角色。

修改自定义角色权限、删除角色、移除 `admin` 角色是高风险操作。系统必须阻止删除最后一名有效管理员。权限码无 POST/PATCH/DELETE API。普通 GET 不写审计。

### 当前用户有效权限

`GET /api/me/permissions` 状态：`FROZEN / IMPLEMENTED`。接口要求 active Cookie Session；邮箱验证策略开启时同时要求 `emailVerified=true`，不要求管理角色；普通 User 也返回 HTTP `200`。

成功 data 固定为：

```json
{
  "managementRoles": ["admin", "teacher"],
  "permissionCodes": ["admin.access", "courses.read"]
}
```

- `managementRoles` 只包含当前用户有效的 `admin/teacher` 系统角色，按 `admin, teacher` 固定顺序返回；普通 User 返回空数组。
- 当前用户没有有效 `admin/teacher` 管理角色时，`permissionCodes` 固定返回空数组，即使数据库中误挂了自定义角色也不能暴露为后台有效权限。通过管理角色门禁后，才汇总当前用户全部有效系统角色和自定义角色权限，仅保留代码注册表中仍有效的 permission code，去重后按 code ASC 排序。
- 响应不返回 role ID、自定义角色名称、课程 ID 或 `course_teacher` 绑定。课程对象级权限继续由具体课程 API 实时检查。
- 响应必须设置 `Cache-Control: no-store`。该接口仅供 Dashboard 决定展示哪些导航和操作入口，不是安全边界；每个 `/api/admin/*` 仍必须重新执行管理角色门禁、权限码和必要的对象级鉴权。
- 该投影不写入或扩展 better-auth Session，身份认证与业务授权保持分离。不得在 admin 命名空间新增第二个当前用户权限接口。

### Dashboard 概览

`GET /api/admin/dashboard/overview` 状态：`FROZEN / IMPLEMENTED`。接口要求 `admin.access`；每个投影还要求各自读权限，权限不足的字段返回 `null`，不得用 `0` 伪装无权限。响应设置 `Cache-Control: no-store`。

成功 data 固定为 `{ pendingReviews, unreadInquiries, failedMediaJobs, unresolvedAlerts, courses, learners, orders }`：

- `pendingReviews: number | null`：当前每个作业与学员的最新提交中，没有有效批改记录的数量，要求 `submissions.read`。
- `unreadInquiries: number | null`：未软删除且未读的商务留言数，要求 `inquiries.read`。
- `failedMediaJobs: number | null`：当前状态为 `failed` 的媒体任务数，要求 `media.read`。
- `unresolvedAlerts: number | null`：当前状态为 `open` 的系统告警数，要求 `alerts.read`。
- `courses: { total, published, unpublished } | null`：未删除课程汇总，要求 `courses.read`。
- `learners: { total, activeLast30Days } | null`：在资格、学习进度、视频进度或提交事实中出现过的去重学员数，以及近 30 天产生学习、视频或提交活动的去重学员数，要求 `progress.read`。
- `orders: { total, pending } | null`：线下课程订单总数和待确认数，只对具有 `course-orders.read` 的管理员返回。

管理员读取全局事实；非管理员管理角色的待批改、课程和学员投影只统计其 `course_teacher` 绑定课程。存储容量是内部运维数据，不通过概览 API 暴露；管理员可在系统状态监控（见下）中只读查看容量快照。

### 管理端学员进度

`GET /api/admin/learner-progress` 状态：`FROZEN / IMPLEMENTED`。要求 `progress.read`，并复用课程对象权限：管理员可读全部课程，教师只能读取自己的 `course_teacher` 绑定课程。

查询参数为 `courseId, page, pageSize, search?, status?`。`courseId` 必填；`search` trim 后最大 100 字符，只匹配学员姓名或邮箱；`status` 只允许 `not_started, learning, completed, review_pending`。排序固定为最近活动非空优先、`lastActivityAt DESC, userId ASC`，响应使用标准分页 envelope。

每项固定返回 `userId, learnerName, learnerEmail, courseId, courseTitle, status, accessState, requiredLessons, completedRequiredLessons, pendingAssignments, courseWatchPercent, lastActivityAt`。必修小节和作业集合来自课程的已发布快照，不读取未发布草稿结构：

- `courseWatchPercent`：课程级观看总进度，公式为 `durationSeconds 总和 > 0 ? min(100, round(累计 positionSeconds ÷ 累计 durationSeconds × 100)) : null`；只统计已发布快照中绑定了视频资产且时长已知的小节，未观看小节的 `positionSeconds` 按 0 计入，无视频小节（或全部时长未知）的课程返回 `null`。`lastActivityAt` 统一输出带时区时间（UTC），与逐节明细接口同源，前端按同一时区渲染。

- `review_pending`：学员至少一份当前最新作业提交没有有效批改；优先级高于其他状态。
- `not_started`：有课程资格历史，但没有小节、视频或提交活动。
- `completed`：已完成已发布快照中的全部必修小节，且没有待批改作业；没有必修小节的课程不会自动判为完成。
- `learning`：其余已有活动的情况。

`accessState` 为 `available | historical`。状态只由 `course_access_grant, lesson_progress, video_progress, submission, submission_review` 与已发布快照推导，不新增可写状态列；撤回的批改不计为有效批改。

### 管理端学员逐节观看进度明细

`GET /api/admin/learner-progress/:userId?courseId=&page=&pageSize=` 状态：`FROZEN / IMPLEMENTED`。要求 `progress.read`，并复用课程对象权限：管理员可读全部课程，教师只能读取自己的 `course_teacher` 绑定课程；目标学员必须存在该课程的访问资格或学习/提交活动事实（沿用列表接口 `candidate` 表达式），无访问事实的 `userId` 返回 404，禁止按任意 `userId` 枚举其他学员。

查询参数为 `courseId, page, pageSize`；`courseId` 必填。分页使用标准 envelope（`respPage`），`page` 默认 1、`pageSize` 默认 20、上限 100；响应设置 `Cache-Control: no-store`。

返回**全部已发布小节**（含未观看小节，未观看时 `lastActivityAt` 为 `null`），排序固定为 `chapter.sortOrder ASC, lesson.sortOrder ASC, lesson.id ASC`。小节集合取自已发布快照，不读取未发布草稿；`total` 与已发布小节数一致，已发布后被软删的章节/小节不返回。每项固定返回 `lessonId, title, isRequired, completed, completedAt, positionSeconds, durationSeconds, watchPercent, lastActivityAt, videoUpdatedAt, chapterId, chapterTitle`：

- `positionSeconds` 取自 `video_progress`；`durationSeconds` 取自 `media_asset.durationSeconds`（与学员端 `listCourseProgress` 同源）。
- `watchPercent` 公式：`durationSeconds > 0 ? min(100, round(positionSeconds / durationSeconds * 100)) : null`；未观看为 0，时长未知为 `null`（UI 显示「0 秒 / 未知%」）。
- `completed` 仍以 `lesson_progress.completed` 为准；`lastActivityAt` 取 `lesson_progress.lastActivityAt`，为空时回退 `video_progress.updatedAt`。
- 汇总信息（`status / accessState / requiredLessons / completedRequiredLessons / pendingAssignments / lastActivityAt`）继续复用列表接口 `GET /api/admin/learner-progress`，本明细接口不重复返回。

## 公开内容与留言

当前剩余内容字段契约已经冻结；实现不得增加兼容字段、通用媒体查询接口或第二套发布模型。

站点内容公开读取接口状态：`IMPLEMENTED`；字段级固定 Schema：`IMPLEMENTED`。

- `GET /api/public/site-config`
- `GET /api/public/home-content`
- `GET /api/public/runtime-config`

`runtime-config` 使用显式白名单，只返回登录和支付前端所需的非敏感开关和公开 OAuth client ID；响应设置 `Cache-Control: no-store`。不得通过该接口暴露 OAuth secret、支付密钥或完整配置表。

公开课程接口状态：`VERIFIED`。

- `GET /api/public/courses`
- `GET /api/public/courses/:courseId`

结构化公开内容接口状态：`FROZEN / IMPLEMENTED`。

- `GET /api/public/portfolio`
- `GET /api/public/portfolio/:caseId`
- `GET /api/public/team`
- `GET /api/public/brands`
- `GET /api/public/social-accounts`

公开案例播放授权接口状态：`FROZEN / IMPLEMENTED`。

- `POST /api/public/portfolio/:caseId/playback-token`
- `GET /api/public/portfolio-playback/:playbackToken/manifest.m3u8`

商务留言接口状态：`FROZEN / IMPLEMENTED`。

- `POST /api/public/inquiries`

公开接口只返回已发布或 `isActive=true` 且未删除的中文内容。管理写接口只保存公开图片资产 ID；本节所有内容资源的公开响应将图片字段解析为 `{ id, url }`，且只接受 `bucketClass=public-assets`、`status=ready`、未删除的图片资产。公开课程封面的 `coverImage` 契约见「公开课程目录」，取代此前 `coverAssetId` 原始 ID 契约。不得新增可枚举的 `/api/public/media-assets/:assetId`，也不得返回 R2 Key 或私有媒体地址。

上述公开只读内容接口的成功响应统一设置
`Cache-Control: public, max-age=30, stale-while-revalidate=120`，用于降低首页、学院和案例页的重复读取延迟；错误响应、运行时配置、播放授权和所有登录/管理接口不得使用该缓存策略。

### 固定站点内容 Schema

`site-config` V1 data 固定为：

```json
{
  "brandName": "浮光AIGC",
  "logoImageAssetId": null,
  "contactEmail": "hello@staraigc.cn",
  "contactPhone": null,
  "address": "南京市",
  "footerText": "浮光AIGC",
  "icpNumber": null,
  "icpUrl": null,
  "inquiryServices": [
    { "id": "ai-workflow", "label": "企业 AI 工作流", "sortOrder": 0 }
  ]
}
```

- `brandName, footerText` 为 `1..200` 字符；`contactEmail` 为有效邮箱且最长 254 字符。
- `contactPhone, address, icpNumber` 可为空；非空时分别最多 `50/500/100` 字符。
- `icpUrl` 只允许 `https`；`logoImageAssetId` 可为空，非空时必须引用 ready 的公开图片。
- `inquiryServices` 为 `1..20` 项；`id` 为唯一的 `^[a-z0-9-]{1,50}$`，`label` 为 `1..100` 字符，`sortOrder` 为 `0..100000` 整数。
- 该文档只控制官网公开内容，不控制 better-auth 应用名、认证回调地址、邮件发件人、服务域名或部署配置。

`home-content` V1 data 固定为：

```json
{
  "hero": {
    "eyebrow": "南京 · 服务全国",
    "positioning": "让 AI 进入真实业务现场",
    "title": "让 AI 进入",
    "accent": "真实业务现场。",
    "outline": "从概念到落地",
    "description": "首页说明",
    "primaryAction": { "label": "预约业务咨询", "href": "/contact" },
    "secondaryAction": { "label": "查看项目案例", "href": "/portfolio" },
    "note": "企业客户 · 内容团队 · AI 应用落地",
    "imageAssetId": null
  },
  "company": {
    "label": "浮光AIGC的工作方式",
    "title": "工作方式标题",
    "description": "工作方式说明",
    "principles": [
      {
        "id": "business-goal",
        "title": "业务目标",
        "description": "说明",
        "sortOrder": 0
      }
    ]
  },
  "businesses": [
    {
      "id": "ai-workflow",
      "title": "企业 AI 工作流",
      "description": "说明",
      "detail": "需求分析 · 流程设计",
      "href": "/portfolio",
      "actionLabel": "查看案例",
      "sortOrder": 0
    }
  ],
  "faq": {
    "label": "合作问答",
    "title": "关于合作",
    "description": "说明",
    "items": [
      {
        "id": "data-boundary",
        "question": "如何处理资料？",
        "answer": "回答",
        "sortOrder": 0
      }
    ]
  },
  "cta": {
    "label": "业务咨询",
    "title": "让 AI 从想法走向执行。",
    "description": "说明",
    "action": { "label": "预约业务咨询", "href": "/contact" },
    "notes": ["从业务问题出发"]
  }
}
```

- 所有必填短标题和按钮文案为 `1..200` 字符，普通说明为 `1..2000` 字符；FAQ answer 最长 5000 字符。
- `principles` 为 `1..6` 项，`businesses` 为 `1..8` 项，FAQ 为 `0..20` 项，CTA notes 为 `0..6` 项；重复项 `id` 在各自数组内唯一，格式与服务 ID 相同。
- `href` 只允许以 `/` 开头的站内路径或 `https` URL，拒绝 `javascript:、data:` 和协议相对 URL。
- 只允许文案、受限链接、公开图片资产引用和排序；不接受 HTML、组件名、CSS、图标代码、视觉 token、任意 section type 或自定义路由。
- 两个站点内容公开读取接口返回当前发布版本的 data；尚未发布统一返回 `404 NOT_FOUND`。`site-config.logoImageAssetId` 在公开响应中改为 `logoImage: { id, url } | null`，`home-content.hero.imageAssetId` 改为 `image: { id, url } | null`；公开响应不保留这两个内部 ID 字段。

### 案例、团队、品牌和社交账号

结构化内容管理接口状态：`FROZEN / IMPLEMENTED`。

四类资源使用独立结构化表和 `isActive` 即时公开，不进入 `site-content` 草稿、版本或回滚。创建默认 `isActive=false`；激活和已激活记录的修改立即影响公开响应。所有管理列表使用通用分页，支持 `isActive` 筛选，按 `sortOrder ASC, id ASC` 稳定排序；管理读取需要 `site-content.read`，写入需要 `site-content.write` 和同源 Origin。

- `GET /api/admin/portfolio`
- `POST /api/admin/portfolio`
- `GET /api/admin/portfolio/:caseId`
- `PATCH /api/admin/portfolio/:caseId`
- `DELETE /api/admin/portfolio/:caseId`
- `GET /api/admin/team`
- `POST /api/admin/team`
- `GET /api/admin/team/:memberId`
- `PATCH /api/admin/team/:memberId`
- `DELETE /api/admin/team/:memberId`
- `GET /api/admin/brands`
- `POST /api/admin/brands`
- `GET /api/admin/brands/:brandId`
- `PATCH /api/admin/brands/:brandId`
- `DELETE /api/admin/brands/:brandId`
- `GET /api/admin/social-accounts`
- `POST /api/admin/social-accounts`
- `GET /api/admin/social-accounts/:accountId`
- `PATCH /api/admin/social-accounts/:accountId`
- `DELETE /api/admin/social-accounts/:accountId`

案例写入字段固定为 `category, classification, title, client, completedMonth, lead, coverImageAssetId, videoAssetId, overview, sections, sortOrder, isActive`。`category` 只允许 `AI 工作流/商业影像/AIGC 培训`，`completedMonth` 使用 `YYYY-MM`；`sections` 最多 20 项，每项为 `{ title, body?, items? }`，items 最多 20 个纯文本。案例不接受富 HTML。公开视频必须是 ready 的私有课程 HLS 资产，其 source 与 manifest Key 必须归属同一资产；assignment 直传视频不能绑定。公开封面必须是 ready 的公开图片。

团队成员写入字段固定为 `name, role, location, experience, education, honors, bio, experienceItems, portraitImageAssetId, portfolioCaseIds, sortOrder, isActive`。`experienceItems` 最多 20 项；`portfolioCaseIds` 最多 20 个且不可重复，只关联未删除案例。公开团队响应只内联当前 active 案例摘要，不直接公开裸媒体资产。

品牌写入字段固定为 `name, logoImageAssetId, websiteUrl, sortOrder, isActive`；社交账号写入字段固定为 `name, logoImageAssetId, url, sortOrder, isActive`。`websiteUrl/url` 可为空或为 `https` URL，Logo 必须是 ready 的公开图片。

写接口返回完整资源。PATCH 为部分更新：未提供的字段保持原值，不应用创建默认值（例如不提供 `isActive` 不会把资源置为停用）。DELETE 先执行引用检查，再软删除并写审计；重复删除返回当前已删除状态，不重复审计。不存在或已删除的公开资源统一返回 `404 NOT_FOUND`，不得暴露 inactive 记录存在性。

`GET /api/public/portfolio` 支持通用分页和 `category` 白名单筛选；列表元素返回 `id, category, classification, title, client, completedMonth, lead, coverImage, overview, sortOrder`。详情额外返回 `hasVideo, sections`，不返回 `videoAssetId`、播放 URL、R2 Key 或内部状态。

`GET /api/public/team` 返回通用分页，元素固定为 `id, name, role, location, experience, education, honors, bio, experienceItems, portraitImage, portfolioCases, sortOrder`；`portfolioCases` 只包含 active 案例的 `id, title, category, coverImage, sortOrder`。`GET /api/public/brands` 元素固定为 `id, name, logoImage, websiteUrl, sortOrder`。`GET /api/public/social-accounts` 元素固定为 `id, name, logoImage, url, sortOrder`。图片描述字段均为 `{ id, url } | null`。

公开案例播放授权实现状态：`FROZEN / IMPLEMENTED`。

`POST /api/public/portfolio/:caseId/playback-token` 仅允许 active 案例关联的 ready 视频，返回 `{ playbackToken, manifestUrl, expiresAt }`。token 有效期 10 分钟，仅绑定 `caseId + assetId`，无需 Cookie；对应 manifest 路径为 `GET /api/public/portfolio-playback/:playbackToken/manifest.m3u8`，每次请求重新检查案例和资产状态。

### 商务留言

商务留言管理与公开创建已实现；蜜罐、限流、去重、持久化后通知和保留策略按以下契约执行。

商务留言管理接口状态：`FROZEN / IMPLEMENTED`。

`POST /api/public/inquiries` 请求体固定为：

```json
{
  "email": "customer@example.com",
  "name": "联系人",
  "company": "公司名称",
  "service": "ai-workflow",
  "budget": "预算范围",
  "message": "需求描述",
  "website": ""
}
```

- `email, name, service` 必填；`company, budget, message, website` 可为空。trim 后上限依次为 `254/100/200/50/100/10000/200` 字符，拒绝控制字符和 HTML 标签；`service` 必须匹配当前已发布 `site-config.inquiryServices[].id`。
- `website` 为隐藏蜜罐字段，对真人不可见；非空即视为机器人提交，返回 `400 INQUIRY_INVALID` 且不写留言。留言防刷由服务端限流、去重与蜜罐承担，无外部人机验证依赖。
- 业务配额最终按 PostgreSQL 记录和事务锁判定：同一 IP 10 分钟最多 5 次、24 小时最多 20 次，全局滚动 1 小时最多 100 次；超限返回 `429 INQUIRY_RATE_LIMITED`。路由还保留 500ms 的进程内最小间隔保护，用于削减同一实例内的瞬时重复请求；它不跨实例共享，也不能替代上述 PostgreSQL 配额。不引入 Redis。
- 对规范化后的 `email + service + message` 计算 dedupe hash；10 分钟内重复请求不创建第二条记录或通知邮件，但仍返回与首次相同的 HTTP `201` 和 `{ status: "received" }`。
- 数据库成功持久化决定 HTTP 成功。提交后尝试发送管理员通知邮件；邮件失败不回滚、不向访客暴露，只生成脱敏 `system_alert`。

管理接口固定为：

- `GET /api/admin/inquiries`：需要 `inquiries.read`，支持 `page, pageSize, search, service, isRead, deleted, from, to`；`search` 只匹配 name/email/company，按 `createdAt DESC, id DESC` 排序。未传 `deleted` 时默认只返回未删除记录；传 `deleted=true` 时只返回已删除记录。列表元素固定为 `id, email, name, company, service, budget, messagePreview, isRead, readAt, notificationStatus, createdAt, deletedAt, purgeAfter`，`messagePreview` 最多 200 字符。
- `GET /api/admin/inquiries/:inquiryId`：需要 `inquiries.read`，返回 `id, email, name, company, service, budget, message, isRead, readAt, notificationStatus, notificationErrorCode, createdAt, updatedAt, deletedAt, purgeAfter`；不返回蜜罐 `website`、dedupe key 或任何未持久化字段。`notificationStatus` 只允许 `pending/sent/failed`。
- `PATCH /api/admin/inquiries/:inquiryId`：需要 `inquiries.write`，请求体只接受 `{ isRead }`；真实变化时写 `inquiry.read_state_changed` 审计。
- `DELETE /api/admin/inquiries/:inquiryId`：需要 `inquiries.write`，软删除并写 `inquiry.deleted` 审计。
- `POST /api/admin/inquiries/:inquiryId/restore`：需要 `inquiries.write`，只恢复软删除未满 30 天的记录并写 `inquiry.restored` 审计。

状态未变化的 PATCH/DELETE/restore 返回 HTTP `200` 当前记录，不重复业务审计。软删除满 30 天或创建满 365 天的留言由系统物理清除；审计不复制姓名、邮箱、公司或正文。普通 GET 不审计。

本节稳定错误码包括 `SITE_CONTENT_SCHEMA_INVALID, SITE_CONTENT_SCHEMA_TOO_NEW, PUBLIC_ASSET_INVALID, PORTFOLIO_INVALID, TEAM_MEMBER_INVALID, BRAND_INVALID, SOCIAL_ACCOUNT_INVALID, INQUIRY_INVALID, INQUIRY_RATE_LIMITED`。站点内容数据 schemaVersion 高于当前部署支持范围时返回 `503 SITE_CONTENT_SCHEMA_TOO_NEW`（升级部署后恢复，客户端无法自行解决）。service 层已把 `document.schemaVersion` 传入解析器（见 `production-readiness-issue-fixes-v1.md` P7）；当前所有文档均为 `schemaVersion=1`，该错误码尚未被读取路径触发。资源引用不合法返回 `400`，被引用资源删除冲突返回 `409 RESOURCE_IN_USE`。

### 公开课程目录

当前纵向切片状态：`VERIFIED`。

`GET /api/public/courses?page=1&pageSize=20` 使用通用分页 envelope，只返回
`isPublished=true` 且未软删除的课程，按 `sortOrder ASC, id ASC` 稳定排序。列表元素字段固定为
`id, title, category, excerpt, coverImage, accessPolicy`；`accessPolicy` 只能为
`free/restricted`。`coverImage` 为 `{ id, url } | null`，`url` 是公开图片地址；未配置封面、
资产非公开图片、非 ready 或已删除时返回 `null`。

`GET /api/public/courses/:courseId[?courseVersionId=:courseVersionId]` 只返回已发布课程的公开介绍和目录摘要。传入 `courseVersionId` 时，接口固定读取该课程的历史发布快照；版本不存在、归属其他课程或快照损坏时拒绝投影内容：

```json
{
  "id": "course-id",
  "title": "课程标题",
  "category": "分类",
  "excerpt": "公开简介",
  "coverImage": null,
  "accessPolicy": "restricted",
  "courseVersionId": "course-version-id",
  "chapters": [
    {
      "id": "chapter-id",
      "title": "章节标题",
      "sortOrder": 0,
      "lessons": [
        {
          "id": "lesson-id",
          "title": "小节标题",
          "isRequired": true,
          "sortOrder": 0
        }
      ]
    }
  ]
}
```

`courseVersionId` 是课程目录、课程小节和独立作业入口复用的发布版本锚点。

目录摘要不包含小节描述、`contentHtml`、`assignmentId`、作业答案、`videoAssetId`、
`accessDays`、HLS 地址或播放 token；封面只返回公开图片 URL，不返回 R2 Key 或私有媒体地址。不存在、未发布或已软删除的课程统一返回
`404 NOT_FOUND`，不向公开调用方暴露草稿存在性。

## 站点内容管理

当前纵向切片状态：`VERIFIED`。Key 白名单、固定字段 Schema、草稿版本、发布历史、乐观锁、审计和回滚密码校验已接入；更新、发布、回滚和公开读取均按本文件“固定站点内容 Schema”验证。

- `GET /api/admin/site-content/:key`
- `PUT /api/admin/site-content/:key/draft`
- `GET /api/admin/site-content/:key/preview`
- `POST /api/admin/site-content/:key/publish`
- `GET /api/admin/site-content/:key/versions`
- `POST /api/admin/site-content/:key/rollback`

`key` 只允许 `site-config` 和 `home-content`。更新草稿、发布和回滚都提交当前 `version`，冲突返回 `409 VERSION_CONFLICT`。发布和回滚写审计，回滚需要当前密码。

案例、团队、品牌和社交账号的接口、字段和公开语义见“公开内容与留言”，不参与本节版本生命周期。

## 课程、结构与教师

当前子切片状态：课程结构、教师对象范围、发布生命周期和课程变更审计为 `IMPLEMENTED`。发布态课程不可修改；管理员必须显式下架后才能编辑，再次发布会生成新的不可变版本快照。

- `/api/admin/courses`：课程列表与创建；GET 支持 `page, pageSize, search, accessPolicy, isPublished`。
- `/api/admin/courses/:courseId`：课程详情、修改和软删除。
- `POST /api/admin/courses/:courseId/publish`
- `POST /api/admin/courses/:courseId/unpublish`
- `GET /api/admin/courses/:courseId/versions`
- `/api/admin/courses/:courseId/chapters`
- `PATCH/DELETE /api/admin/chapters/:chapterId`
- `/api/admin/chapters/:chapterId/lessons`
- `PATCH/DELETE /api/admin/lessons/:lessonId`
- `/api/admin/courses/:courseId/assignments`（课程作用域作业，见「作业、提交与批改」）
- `GET/PUT /api/admin/courses/:courseId/teachers`（教师绑定 slice 已实现）

课程字段包含 `title, category, excerpt, content_html, cover_asset_id, access_policy, access_days, is_published, sort_order`，`access_policy` 只允许 `free/restricted`。教师对所有课程子资源的访问都必须验证 `course_teacher`。

课程列表的 `search` trim 后最长 100 字符，匹配标题或分类；`accessPolicy` 只允许 `free/restricted`，`isPublished` 只允许 `true/false`。筛选在数据库分页前执行，按 `createdAt DESC, id ASC` 稳定排序；教师查询先受 `course_teacher` 对象范围限制。非法筛选返回 `400 VALIDATION_ERROR`。

无课程范围的全局 `GET/POST /api/admin/assignments` 已移除，作业只能通过课程作用域端点访问；作业本身的版本化契约见「作业、提交与批改」。章节和小节的 `PATCH` 通过 `sortOrder` 维护顺序，`DELETE` 为软删除；删除章节会在同一事务中软删除其有效小节。四个写请求都必须携带 `expectedDraftVersion`，冲突返回 `409 VERSION_CONFLICT`。

小节专用的 `GET/PUT /api/admin/lessons/:lessonId/assignments` 已提供 M:N 整体替换接口；GET 返回 `{ lessonId, assignmentIds, updatedAt }`，PUT 必须回传 GET 得到的 `expectedUpdatedAt`，服务端在同一事务中按该版本条件更新，版本已变化返回 `409 VERSION_CONFLICT`，避免并发整体替换丢更新。但当前课程详情的普通小节新增/编辑仍读写 legacy `lesson.assignmentId`，管理端尚未把 `assignmentIds[]` 作为唯一编辑来源。迁移完成前，不能把 legacy 字段描述成仅供数据库迁移使用。

发布态课程的 PATCH、软删除、章节/小节新增、修改、删除和教师整体替换统一返回 `409 COURSE_PUBLISHED_IMMUTABLE`。`POST .../unpublish` 要求 `courses.publish` 和同源 Origin；草稿课程重复下架返回 `409 COURSE_NOT_PUBLISHED`。发布时在同一事务中写入递增 `versionNo` 的 `course_version` 快照、切换发布状态并记录审计；下架后修改并再次发布会产生新版本。`GET .../versions` 要求 `courses.read` 和课程对象范围，按版本号倒序返回历史快照。该模型不支持线上版本与并行编辑草稿同时存在；编辑必须先让课程从公开和学员读取中下架。

发布课程要求结构有效；关联视频必须为真实对象已确认的 `ready` 课程 HLS 资产，且 source 与 manifest Key 必须归属同一资产；assignment 直传视频不能绑定到课程小节。需要人工批改的课程必须为 `restricted` 并至少绑定一名教师。课程更新、软删除、章节/小节新增与改删、教师替换、发布和下架均与业务写入在同一事务中记录 actor、before/after 和请求审计上下文。

## 学习与进度

当前纵向切片状态：学习目录与进度 `VERIFIED`，播放授权 `FROZEN / IMPLEMENTED`。

- `GET /api/me/courses`
- `GET /api/me/courses/:courseId`
- `GET /api/me/lessons/:lessonId`
- `PUT /api/me/lessons/:lessonId/progress`
- `GET /api/me/courses/:courseId/progress`

### 课程列表

`GET /api/me/courses?page=1&pageSize=20` 使用通用分页 envelope：

```json
{
  "items": [
    {
      "id": "course-id",
      "title": "课程标题",
      "category": "分类",
      "excerpt": "公开简介",
      "coverImage": null,
      "accessPolicy": "free",
      "accessState": "available"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20
}
```

`accessPolicy` 只能是 `free` 或 `restricted`；`accessState` 只能是 `available` 或 `historical`。列表只返回已发布课程：active Cookie Session 用户可以看到免费课程；当 `email_verification_enabled=true` 时还必须已验证邮箱，关闭时 active 未验证用户也可按授权读取。受限课程需要有效资格，资格过期或撤销但存在本人历史进度时以 `historical` 返回。`historical` 课程只能读取本人进度，不能读取受限内容。

### 课程与小节详情

`GET /api/me/courses/:courseId` 成功返回：

```json
{
  "id": "course-id",
  "title": "课程标题",
  "category": "分类",
  "excerpt": "公开简介",
  "coverImage": null,
  "accessPolicy": "restricted",
  "chapters": [
    {
      "id": "chapter-id",
      "title": "章节标题",
      "sortOrder": 0,
      "unlockDay": 1,
      "unlockAt": "2026-08-03T16:00:00.000Z",
      "unlockState": "unlocked",
      "lessons": [
        {
          "id": "lesson-id",
          "title": "小节标题",
          "description": "小节说明",
          "assignmentIds": [],
          "isRequired": true,
          "sortOrder": 0
        }
      ]
    }
  ]
}
```

每章带 `unlockDay`（正整数，缺失/非法默认 1）、`unlockAt`（第 unlockDay 个有效授权自然日的北京时间零点，ISO 瞬时；不可达为 `null`）和 `unlockState: 'unlocked' | 'locked'`。锁定章的 `lessons` 只返回 `{ id, title }`，不返回 `description`、`assignmentIds`、`isRequired`、`sortOrder`；已解锁章返回完整小节。免费课程不参与解锁，`unlockState` 恒为 `unlocked`、`unlockAt` 为 `null`。解锁计算全部在服务端按 `Asia/Shanghai`（UTC+8）进行，禁用浏览器本地时间。

`GET /api/me/lessons/:lessonId` 成功返回：

```json
{
  "id": "lesson-id",
  "chapterId": "chapter-id",
  "title": "小节标题",
  "description": "小节说明",
  "assignments": [],
  "videoAssetId": null,
  "isRequired": true,
  "sortOrder": 0
}
```

`assignments` 按当前发布快照中的 `lesson_assignment.sort_order` 返回；每项包含 `{ id, versionId, name, contentDoc, contentHtml, contentText, attachments }`。接口不得返回永久 R2 URL、HLS 地址或播放 token。接口要求 active Cookie Session；当 `email_verification_enabled=true` 时还要求 `emailVerified=true`，关闭时 active 未验证用户也可访问。受限课程详情和小节内容仍要求有效资格。课程或小节软删除返回 `404 NOT_FOUND`，未发布课程返回 `409 COURSE_NOT_PUBLISHED`，历史受限课程内容读取返回 `403 COURSE_ACCESS_REQUIRED`；受限课程当前有效资格下，所属章节尚未按自然日解锁时，小节内容读取返回 `403 LESSON_LOCKED`。

### 学习进度

`PUT /api/me/lessons/:lessonId/progress` 请求体至少包含一个字段：

```json
{
  "completed": true,
  "positionSeconds": 120
}
```

`completed` 为可选 boolean；`positionSeconds` 为可选非负整数秒。提交位置时，服务端从关联媒体资产读取 `durationSeconds`；已知时必须满足 `positionSeconds <= durationSeconds`，未知时只接受 `0`。`completed=true` 标记完成；**仅显式 `completed=false` 可取消完成**（清空 `completed` 与 `completedAt`）；普通进度上报（position-only）不得回退完成态。进度写入只允许当前用户自己的已发布课程，并在一个事务中更新相关进度记录。受限课程当前有效资格下，所属章节尚未解锁时返回 `403 LESSON_LOCKED`。

成功返回：

```json
{
  "lessonId": "lesson-id",
  "completed": true,
  "completedAt": "2026-07-18T12:00:00.000Z",
  "positionSeconds": 120,
  "durationSeconds": 600,
  "lastActivityAt": "2026-07-18T12:00:00.000Z",
  "updatedAt": "2026-07-18T12:00:00.000Z"
}
```

`GET /api/me/courses/:courseId/progress?page=1&pageSize=100` 使用通用分页 envelope，`items` 只包含当前用户已经产生过进度的小节，元素为上述进度对象；未产生进度的小节不会凭空创建记录。本人历史进度在资格过期或撤销后仍可读；没有历史进度的受限课程仍要求有效资格。用户不能读取或修改其他用户的进度。

学习接口错误码：未认证为 `401 UNAUTHORIZED`，无有效受限资格为 `403 COURSE_ACCESS_REQUIRED`，资源不存在为 `404 NOT_FOUND`，课程未发布为 `409 COURSE_NOT_PUBLISHED`，进度字段或范围无效为 `400 PROGRESS_INVALID`。

播放授权接口状态：`FROZEN / IMPLEMENTED`。

- `POST /api/me/lessons/:lessonId/playback-token`
- `GET /api/me/playback/:playbackToken/manifest.m3u8`

`POST /api/me/lessons/:lessonId/playback-token` 要求 active Cookie Session；当 `email_verification_enabled=true` 时还要求已验证邮箱，关闭时 active 未验证用户也可访问。请求体为空。课程和小节必须已发布，视频资产必须为 `kind=video, status=ready`；restricted 课程还必须有当前有效资格。成功返回 HTTP `200`：

```json
{
  "playbackToken": "signed-token",
  "manifestUrl": "/api/me/playback/signed-token/manifest.m3u8",
  "expiresAt": "2026-07-19T12:10:00.000Z"
}
```

token 有效期 10 分钟并绑定 `userId + lessonId + assetId`，不得作为 `Authorization: Bearer` 使用。`GET /api/me/playback/:playbackToken/manifest.m3u8` 仍要求同一用户 Cookie Session，并重新检查课程发布状态和当前资格；成功返回 `application/vnd.apple.mpegurl`，将分片改写为 15 分钟 R2 签名 URL，不使用 JSON envelope。资格撤销立即阻断新 token 和新 manifest，已经签发的分片 URL 最多继续有效 15 分钟。

manifest 路径是 playback token 出现在 URL 中的唯一协议例外。Web 应用请求日志只记录 method 和不含 query 的 pathname，并将学员 manifest 路径固定规范化为 `/api/me/playback/[REDACTED]/manifest.m3u8`。应用日志、错误上报、反向代理和 CDN 不得记录原始 token、Cookie、manifest 内容或已签名分片 URL；仓库外的 access log 配置按 `DEPLOYMENT.md` 作为生产阻断项验收。

错误码包括 `403 COURSE_ACCESS_REQUIRED`、`403 LESSON_LOCKED`、`404 NOT_FOUND`、`409 COURSE_NOT_PUBLISHED`、`409 MEDIA_NOT_READY` 和 `400 PLAYBACK_TOKEN_INVALID`；过期、签名错误、用户不匹配或资源不匹配统一使用 `PLAYBACK_TOKEN_INVALID`，不得泄露 token 内容。播放令牌签发时校验章节解锁状态；manifest 读取不逐次查库，依赖已签发 token 的既有校验。

### 受限课程自然日解锁（方案 C）

- 锚点 = 该用户该课程全部授权记录（含已撤销/已过期）中最早 `startsAt`；首次获得权限那天 = 第 1 天。授权行只更新不删除。
- 进度 = 累计“授权有效自然日”：每张授权有效区间 `[startsAt, min(expiresAt, now, revokedAt))`，合并去重叠后按北京时间自然日去重累计 = `elapsedDays`。过期/撤销期间无授权的日子不计入（暂停），重购从暂停处继续。
- 解锁判定：`unlockDay <= elapsedDays`。
- 预计解锁日期：从锚点累计满第 `unlockDay` 个有效授权自然日的日期（北京时间零点）。
- 时区固定 `Asia/Shanghai`（UTC+8），服务端计算，禁用浏览器本地时间；`unlockDay` 缺失/非法默认 1（存量快照兼容）。
- `chapter.unlock_day` 默认 1 保证存量课程行为不变；章节编辑 UI 支持设置正整数 `unlockDay`，草稿→发布生效。
- 服务端门禁统一返回 `403 LESSON_LOCKED`：小节详情、进度写入、播放令牌签发、课程作业列表（只列已解锁章节作业）、作业详情、提交读取/创建、作业附件访问、提交附件下载令牌。

## 课程访问资格

当前阶段 5 资格与课程订单子切片状态：`VERIFIED`。人工资格流水、课程订单创建/确认/取消/退款及订单驱动资格已实现并通过后端契约测试、构建和迁移检查。阶段 4 已接入 `course_access_grant` 的只读有效资格查询；所有阶段 5 写入都追加独立记录，不能覆盖或删除历史。

- `GET /api/admin/courses/:courseId/access-grants`：按课程分页读取全部资格流水。
- `POST /api/admin/courses/:courseId/access-grants`：创建人工资格，只有 `restricted` 课程允许。
- `POST /api/admin/access-grants/:grantId/revoke`：撤销一条资格。
- `GET /api/me/course-access-grants?courseId=<courseId>&page=1&pageSize=100`：分页读取当前用户自己的资格历史；`courseId` 是可选白名单筛选。

人工资格请求体为 `{ userId, days, reason }`。`days` 为正整数，`reason` 为必填且最多 2000 个字符；每次人工赠送生成独立 `sourceType=manual` 记录。新记录的 `startsAt` 为 `max(now, 当前用户该课程未撤销资格的最晚 expiresAt)`，`expiresAt` 为起点顺延 `days` 天。

资格响应包含 `id, courseId, userId, sourceType, sourceId, startsAt, expiresAt, grantedBy, reason, revokedAt, revokedBy, revokeReason, createdAt`；管理端列表额外返回被赠送用户的 `userName, userEmail`（按 `user_id` join `user` 表，学员端接口不返回）。资格列表使用通用 `{ items, total, page, pageSize }` 分页，按 `createdAt DESC, id DESC` 稳定排序，后台读取包含已撤销历史。学员接口始终强制当前 Session `userId` 条件；传入 `courseId` 时再追加课程条件，不传时保持本人全部资格历史行为。`courseId` 只接受 `1..128` 位 ASCII 字母、数字、`_` 和 `-`；重复 query 参数或非法字符返回 `400 COURSE_ACCESS_GRANT_INVALID`。

撤销请求体为 `{ reason, currentPassword }`。撤销只写入 `revokedAt, revokedBy, revokeReason`，不删除进度、提交或其他资格，并在同一事务内写审计。重复撤销返回 `409 ACCESS_GRANT_STATE_CONFLICT`；无效参数返回 `400 COURSE_ACCESS_GRANT_INVALID`。

- `GET /api/admin/course-orders`
- `POST /api/admin/course-orders`
- `POST /api/admin/course-orders/:orderId/confirm`
- `POST /api/admin/course-orders/:orderId/cancel`
- `POST /api/admin/course-orders/:orderId/refund`

订单创建、确认、取消和退款均已实现。订单列表支持 `status, userId, courseId` 白名单筛选和通用分页；创建只能产生 `pending`。确认收款和整单退款要求当次 `currentPassword`，并在同一事务内完成条件状态更新、对应资格写入/撤销和审计。错误码为 `COURSE_ORDER_INVALID`、`COURSE_ORDER_EXTERNAL_TRADE_CONFLICT` 和 `COURSE_ORDER_STATE_CONFLICT`。

## 作业、提交与批改

当前纵向切片状态：作业独立编辑页、学员提交（Tiptap `contentDoc`）、作业媒体（图片/PDF/附件 Node 流式上传、视频 COS 分片直传）、管理端批改、批改撤回、原作业版本只读页、统一待批改队列与管理员/教师/学员权限为 `IMPLEMENTED`。新建提交在同一事务内从正文提取媒体引用并强制数量/大小/归属/状态/课程权限，绑定后清除资产 `pendingExpiresAt`。

- `POST /api/me/assignments/:assignmentId/submissions`
- `GET /api/me/assignments/:assignmentId/submissions`
- `GET /api/me/assignments/:assignmentId`
- `GET /api/me/courses/:courseId/assignments`
- `GET /api/me/submissions/:submissionId/reviews`
- `GET /api/admin/assignments/:assignmentId/submissions`
- `GET /api/admin/submissions/:submissionId/reviews`
- `POST /api/admin/submissions/:submissionId/reviews`
- `POST /api/admin/submission-reviews/:reviewId/invalidate`
- `GET/POST /api/admin/courses/:courseId/assignments`
- `GET/PATCH/DELETE /api/admin/assignments/:assignmentId`
- `GET /api/admin/assignments/:assignmentId/versions`
- `GET /api/admin/assignments/:assignmentId/versions/:versionId`
- `POST /api/admin/assignments/:assignmentId/publish`
- `POST /api/admin/assignments/:assignmentId/versions/:versionId/restore`
- `GET/PUT /api/admin/lessons/:lessonId/assignments`
- `GET /api/admin/grading`（统一跨课程待批改队列）
- `GET /api/admin/submissions/:submissionId`
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/media`
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/media/video/authorize`
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/media/video/confirm`
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/media/video/cancel`
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId/access`
- `POST /api/me/assignments/:assignmentId/media`
- `POST /api/me/assignments/:assignmentId/media/video/authorize`
- `POST /api/me/assignments/:assignmentId/media/video/confirm`
- `POST /api/me/assignments/:assignmentId/media/video/cancel`
- `POST /api/me/assignments/:assignmentId/media/:assetId/access`

### 教师作业管理（课程作用域，版本化）

Assignment 归属单一 Course。所有管理端作业端点通过 `requireCoursePermission` 同时校验全局权限（`assignments.read` / `assignments.write`）和课程对象范围：教师必须在 `course_teacher` 中绑定该课程，管理员覆盖全部课程。不存在无课程范围的全局作业列表。

- 正文为受限 Tiptap JSON（`contentDoc`）：节点白名单 `doc/paragraph/heading/text/bulletList/orderedList/listItem/blockquote/codeBlock/hardBreak/table/tableRow/tableHeader/tableCell/assetImage/assetVideo/assetFile`，标记白名单 `bold/italic/strike/code/link`（link 仅 https）；序列化后最长 100000 字符、嵌套至多 20 层；作业名最长 200 字符。非法文档返回 `400 ASSIGNMENT_CONTENT_INVALID`。表格单元格只允许 `colspan/rowspan/colwidth/align` 白名单属性；资产节点只保存 `assetId` 与展示属性（alt/caption/align/width/label/displayMode），禁止 URL、对象 Key、Bucket 或 Base64。
- 版本不可变：`POST` 创建作业和版本 1；`PATCH` 不改历史版本，而是复制出新草稿版本，必须携带 `expectedCurrentVersionId` 乐观锁，不匹配返回 `409 ASSIGNMENT_VERSION_CONFLICT`。
- `POST …/publish` 将 `published_version_id` 指向当前版本（可带 `expectedCurrentVersionId`）；`POST …/versions/:versionId/restore` 把历史版本复制为新的当前草稿版本，不回写旧行。
- 媒体必须出现在正文具体位置；保存时服务端遍历规范化后的 `contentDoc`，按首次出现顺序提取并去重 `assetId`，同一资产使用不同节点类型时拒绝（客户端附件列表不是安全真源）。每版本/每次提交：媒体（图片 + 视频 + 附件）合计最多 100 个、合计 ≤1 GB，不设单文件大小上限（仅 MP4/WebM；JPEG/PNG/GIF/WebP/PDF/DOCX/XLSX/PPTX/TXT/CSV）。保存新版本时，用户所有的媒体必须来自当前作业、当前用户、未过期的 completed assignment 上传会话；已绑定媒体只可在同一作业的后续版本、发布和恢复中复用。保存、发布与提交前必须确认每个资产存在、`ready`、类型匹配且可被当前业务主体引用。
- 调度字段 `availableFrom / dueAt / maxAttempts` 存于 assignment 行；`availableFrom` 不得晚于 `dueAt`。
- 小节绑定为课程内 M:N：`GET /api/admin/lessons/:lessonId/assignments` 返回 `{ assignmentIds, updatedAt }`，`PUT` 以整体替换语义写入并必须携带 `expectedUpdatedAt`；版本冲突返回 `409 VERSION_CONFLICT`，只接受同课程作业。
- 创建、修改、发布、恢复、删除和绑定变更均写审计。

当前实现限制：作业 `publish` 只推进 Assignment 的 `publishedVersionId`，不会推进所属课程 `draftVersion` 或生成新的 `course_version`；已发布课程的学员读取仍以已有课程快照为准。快照加载会校验课程版本、快照根、章节、小节、作业和作业版本的完整归属图；同一快照中同一作业的版本与调度事实必须一致。引用图损坏统一 fail closed 为 `500 COURSE_SNAPSHOT_INVALID`。

### 批改队列

`GET /api/admin/grading?status=pending|reviewed|superseded|late&page=&pageSize=&courseId=` 返回统一跨课程待批改队列（需要 `submissions.read`）：管理员覆盖全部课程，教师按 `course_teacher` 收敛课程范围；提供 `courseId` 时只返回该课程，且仍受当前用户的课程对象权限约束。状态为事实推导：每位学员最新提交在无有效批改时为 `pending`，存在有效批改为 `reviewed`，更早且未批改的提交为 `superseded`（不新增状态表）；默认 `pending`，排序为未批改优先、`submittedAt` 升序。队列行包含 `id, assignmentId, assignmentName, assignmentVersionId, courseId, courseTitle, userId, userName, userEmail, attemptNo, isLate, submittedAt, status`。非法 `status` 返回 `400 VALIDATION_ERROR`。Dashboard 待批改数量与队列使用同一派生条件。

`GET /api/admin/assignments/:assignmentId/submissions` 保留按作业查询（支持 `?status=pending|reviewed|superseded|late`，语义同上）；不携带 `status` 时保持原有提交列表行为。

学员批改历史端点状态：`IMPLEMENTED`。`GET /api/me/submissions/:submissionId/reviews` 只允许提交所有者读取，并保留资格失效后的本人历史读取语义。

提交请求体：

```json
{
  "contentDoc": { "type": "doc", "content": [] },
  "documentSchemaVersion": 1,
  "expectedAssignmentVersionId": "published-assignment-version-id",
  "courseVersionId": "published-course-version-id",
  "lessonId": "lesson-id"
}
```

- `contentDoc` 为必填受限 Tiptap JSON（与作业正文同一白名单：文本、表格、资产节点），服务端校验后保存并作为提交正文真源；旧 HTML 客户端由服务端转换为安全段落投影写入 `contentHtml` 兼容列。
- `documentSchemaVersion` 可选，缺省 1。
- `expectedAssignmentVersionId` 为必填字符串，必须等于当前课程发布快照绑定的作业版本；版本变化返回 `409 ASSIGNMENT_VERSION_CHANGED`，客户端必须保留正文和已完成上传并刷新后重试。
- `courseVersionId` 和 `lessonId` 可选，但页面内提交必须原样透传读取时的版本与小节上下文；字段一旦出现必须为非空字符串。历史课程版本可读但不能创建新提交，返回 `409 COURSE_VERSION_CHANGED`。
- 服务端从 `contentDoc` 提取媒体引用（客户端不传附件列表），只能引用当前用户拥有、私有业务 Bucket、状态 `ready` 且 Key 位于 `assignment-media/{userId}/` 的资产；对应上传会话必须属于当前作业、状态为 `completed` 且未过期。遗留 `attachments/{userId}/` 资产不具备作业 scope，不能绑定提交。不存在、已删除、非本人、未 ready、跨作业、已过期或已绑定的资产统一返回 `400 SUBMISSION_ATTACHMENT_INVALID`。旧版请求体携带非空 `attachmentAssetIds` 会显式返回 `400 SUBMISSION_ATTACHMENT_INVALID`，不会静默丢弃。
- 媒体数量与合计大小限制与作业版本相同（合计最多 100 个 / 合计 ≤1 GB，无单文件上限）。同一资产使用不同节点类型时拒绝；同类型重复节点按首次出现去重。业务限制、资产 pending 认领、`submission` 和 `submission_attachment` 写入处于同一数据库事务；认领失败时提交整体回滚，不复制或移动对象。
- 成功创建返回 HTTP `201` 和完整 `submission`，包含 `id, assignmentId, assignmentVersionId, userId, attemptNo, contentHtml, contentDoc, documentSchemaVersion, isLate, submittedAt, attachments`；附件包含 `id, assetId, originalName, sizeBytes, mimeType, kind, status, createdAt`（来自 `media_asset`，不靠扩展名猜测）。
- 两个提交列表接口都使用 `{ items, total, page, pageSize }` 分页。免费课程和当前有有效资格的受限课程可读取本人列表；受限课程资格结束或撤销后，只有存在本人历史提交时才可读取历史提交、评分和反馈，没有本人历史提交时返回 `403 COURSE_ACCESS_REQUIRED`。无论资格状态如何，都不能新建提交。

`GET /api/me/assignments/:assignmentId` 返回当前用户可读的作业摘要：

```json
{
  "courseId": "course-id",
  "courseVersionId": "published-course-version-id",
  "isCurrentCourseVersion": true,
  "lessonId": "lesson-id",
  "lessonTitle": "小节标题",
  "accessState": "available",
  "assignment": {
    "id": "assignment-id",
    "versionId": "assignment-version-id",
    "name": "作业名称",
    "contentDoc": { "type": "doc", "content": [] },
    "contentHtml": "<p>作业要求</p>",
    "contentText": "作业要求",
    "attachments": []
  }
}
```

`GET /api/me/assignments/:assignmentId` 接受可选 `courseVersionId` 和 `lessonId` query。`courseVersionId` 锁定作业正文所属的不可变课程快照，`lessonId` 锁定多小节绑定中的入口；不提供 `lessonId` 时，有效 restricted 资格会选择第一个已解锁绑定。响应的 `courseVersionId` 和 `lessonId` 必须继续用于页面链接和提交。

`accessState` 只允许 `available/historical`。免费课程或有效 restricted 资格返回 `available`；restricted 资格失效后，只有作业存在本人历史提交时返回 `historical`，否则返回 `403 COURSE_ACCESS_REQUIRED`。`isCurrentCourseVersion=false` 表示正文来自历史快照，页面只读。历史快照只决定展示内容，授权始终使用当前发布版本的 `accessPolicy`，不允许通过旧快照绕过当前课程权限。接口不返回他人提交或管理字段。

`GET /api/me/courses/:courseId/assignments` 接受可选 `courseVersionId`，返回 `{ courseVersionId, isCurrentCourseVersion, accessState, items }`，`items` 元素与上述作业摘要相同。有效访问先过滤已解锁章节，historical 访问先过滤当前用户已有提交的作业，然后按 `assignmentId` 去重；因此同一作业绑定多个小节时只返回一项，并稳定保留第一个可见绑定的 `lessonId/lessonTitle`。作业详情、提交读取/创建、作业附件访问和提交附件下载令牌在“有效资格 + 章节未解锁”时返回 `403 LESSON_LOCKED`；历史提交仍可读。该接口不改变公开课程目录不返回 `assignmentId` 的契约。

`GET /api/me/submissions/:submissionId/reviews?page=1&pageSize=20` 要求 active Cookie Session，只允许 `submission.userId` 等于当前 Session 用户。他人 submission 统一按 `404 SUBMISSION_NOT_FOUND` 处理，不复用 `/api/admin` 权限门禁。有效 restricted 资格时可读；资格失效或撤销后，该 submission 本身作为本人历史提交，仍可读完整批改历史。接口使用通用分页 envelope，按 `createdAt DESC, id DESC` 排序，元素字段固定为 `id, submissionId, reviewerId, reviewerName, grade, feedback, createdAt, invalidatedAt`；已撤回的批改不会出现在学员端列表（响应形状保留 `invalidatedAt` 字段，恒为 `null`）。不返回教师邮箱、内部角色、权限或其他管理字段。

批改请求体：

```json
{
  "grade": 0,
  "feedbackDoc": { "type": "doc", "content": [] }
}
```

- `grade` 为必填 `0..100` 整数。`feedbackDoc` 为受限 Tiptap JSON（节点白名单同作业正文，标记白名单为 `bold/italic/code/link`，不含 strike）；提供 `feedbackDoc` 时服务端将其序列化镜像到纯文本 `feedback` 列。也可只提供非空纯文本 `feedback`（最大 20000 字符）；两者至少其一。
- 每次批改生成新 `submission_review`，不更新或覆盖历史记录；当前结果取最新 `invalidated_at IS NULL` 记录。管理端批改历史响应包含 `feedbackDoc, invalidatedAt, invalidatedBy, invalidationReason`；学员端批改历史不包含已撤回记录，契约见上文。
- `POST /api/admin/submission-reviews/:reviewId/invalidate` 撤回批改：请求体 `{ reason }`，原因必填且最长 2000 字符。撤回只写 `invalidated_at/by/reason`，不硬删除；只有原批改教师或管理员可撤回（教师还必须仍绑定该课程），否则返回 `403`；重复撤回返回 `409 REVIEW_ALREADY_INVALIDATED`。撤回写审计。
- 批改者必须拥有 `submissions.review`，并通过课程对象级 `course_teacher` 校验；管理员可管理全部课程。
- `free` 课程禁止人工批改，返回 `FREE_COURSE_REVIEW_FORBIDDEN`；`restricted` 课程的新提交必须有有效课程访问资格，否则返回 `403 COURSE_ACCESS_REQUIRED`。资格流水由独立的 `course_access_grant` 生命周期维护，不能用通用订单或标签替代。
- 未认证返回 `401`，无对象权限返回 `403`，资源不存在返回 `404`，不可接受的课程状态返回 `409`。

### 作业媒体上传与访问

作业媒体分两类通道（frozen spec §9/§10）：

- 非视频（图片、PDF、普通附件）：浏览器 `multipart/form-data` 上传到 `POST /api/admin/courses/:courseId/assignments/:assignmentId/media`（管理端，需要 `assignments.write` + 课程对象权限）或 `POST /api/me/assignments/:assignmentId/media`（学员端，需要已发布作业、有效资格且未到开放时间）。服务端流式落盘校验真实 MIME、ClamAV、扩展名与大小，写入 `media_asset`（`private-business`，Key 为 `assignment-media/{userId}/{assetId}/original.{ext}`），创建 `media_upload_session(completed)` 并返回 `{ asset: { id, kind, originalName, mimeType, sizeBytes, status } }`。客户端只有在 `kind`、`mimeType` 与 `status=ready` 一致时才将上传项标记为成功。
- 视频（MP4/WebM）：严格走 COS 分片直传，Node 不接收视频字节、不保存视频临时文件。作业端使用 `POST …/media/video/authorize`（请求体 `{ filename, mimeType, sizeBytes }`），管理媒体使用 `POST /api/admin/media-assets/video/authorize`（请求体 `{ filename, mimeType, sizeBytes, title, idempotencyKey }`，幂等键也接受 `Idempotency-Key` header）；服务端校验登录、业务权限、扩展名/MIME/声明大小、业务作用域和配额，生成固定 Key，并校验 `COS_BUCKET === R2_PRIVATE_BUCKET` 与 region 一致后签发只绑定单 Bucket + 单 Object Key 的短期 STS。STS 成功后才创建 `media_upload_session(pending)` 与 `media_asset(processing)`；缺少配置或 STS 不可用返回 `503 COS_STS_UNAVAILABLE`，不创建资产或会话。响应包含 `{ sessionId, assetId, key, bucket, region, credentials, expiresAt }`，永久 SecretId/SecretKey 永不出现在响应、日志或浏览器。
- 浏览器用腾讯 COS 官方 SDK 分片上传（建议 8 MB 分片、并发 3）；上传完成调用 `POST …/media/video/confirm` 或 `POST /api/admin/media-assets/video/confirm`（`{ sessionId }`），服务端只使用数据库中的 `sourceKey` 执行 HEAD，核对存在、大小与 Content-Type，成功后写 `session=completed`、`asset=processing`、唯一 `media_job=pending`。confirm 重放返回同一资产和任务，不重复创建 job；资产只有 Worker 完成安全扫描及必要处理后才能变为 `ready`。HEAD、大小或 MIME 不匹配时会话置为 `failed`，资产置为 `failed` 并软删除。失败或取消调用对应 `POST …/media/video/cancel`（`{ sessionId, reason? }`），更新会话、软删除预留资产并尽力删除 COS 源对象；删除失败由清理任务重试。授权、确认、取消都写审计，审计不含文件内容、Key 以外的临时凭据或临时 URL。
- 生产授权还必须通过五个 `COS_*`、完整 `R2_PRIVATE_*`、Bucket/Region/endpoint 一致性校验：`COS_BUCKET == R2_PRIVATE_BUCKET`、`COS_REGION == R2_PRIVATE_REGION`，且 `R2_PRIVATE_ENDPOINT` 的 COS 地域匹配；`COS_STS_ENDPOINT` 缺失、非腾讯 STS 或地域不匹配时 fail closed，返回 `503 COS_STS_UNAVAILABLE`，不创建资产或会话。
- 作业视频 confirm 创建 `video-scan` pending job，管理后台视频 confirm 创建 `transcode` pending job；两者都保持 `asset=processing`，只有 Worker 完成安全扫描和必要处理后才可进入 `ready`。
- 同一作业作用域上传额度：在途/已完成会话合计最多 100 个、合计 ≤1 GB；最终数量与大小在保存/提交时从正文引用再次校验。

媒体读取：`POST /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId/access`（`assignments.read` + 课程对象权限）与 `POST /api/me/assignments/:assignmentId/media/:assetId/access`（学员本人资格 + 发布版本/本人提交引用）返回 `{ url, disposition, expiresAt, mimeType, kind }`，签名 URL 默认 10 分钟、可请求 `{ disposition: "download" }`；不写入数据库、日志或正文。批改页与学员提交页的内嵌播放使用原生 `<video controls playsInline preload="metadata">` + 短期 inline URL；播放失败保留下载兜底，不接入转码。

批量媒体签发：`POST /api/me/assignments/:assignmentId/media-access`（active Cookie Session、同源 Origin；`email_verification_enabled=true` 时要求已验证邮箱）一次返回作业页全部媒体凭证，响应 `Cache-Control: no-store`，独立限流 key `assignment-media-batch:{userId}` 300 次/小时（不与 `attachment-access` 共享计数）。响应 `{ code: 0, data: { media: [...], attachments: [...] } }`，两项均为 `{ id, kind, mimeType, inlineUrl, downloadUrl, expiresAt }`，`kind` 三值 `image|video|attachment`，URL 有效期 10 分钟（inline 与 download 同 TTL）：

- `media[]`：本作业已发布版本引用的资产 ∪ 本人全部提交引用的资产，按 `assetId` 去重（先版本后提交）；过滤 `status='ready'`、`deletedAt IS NULL`、`bucketClass='private-business'`；未引用的孤儿资产不进批量（不做 `ownerUserId` 放行）；单作业超过 500 项时截断（分页 P2 另行实现）。
- `attachments[]`：当前用户可见的作业版本附件（复用单附件 access 的可见性判定：当前可见 / 本人历史提交 / 章节解锁），章节未解锁附件不进批量；`attachments[]` 是 `media[]` 的行级视图——同一资产会以 `assetId`（`media[]`）与附件行 id（`attachments[]`）各出现一次，两个 id 空间用途不同（正文按 assetId、附件列表按行 id），凭证同 TTL。
- 错误码与单媒体 access 对齐：`401 UNAUTHORIZED`、`403 COURSE_ACCESS_REQUIRED`、`404 NOT_FOUND`、`409 ASSIGNMENT_NOT_AVAILABLE` / `ASSIGNMENT_NOT_PUBLISHED`、`429 RATE_LIMITED`、`500 INTERNAL_ERROR`。
- 批量端点内逐个签发，任一项失败即整体失败（不产生部分凭证），前端整体重试；前端作业页以 `['assignment-media-access', assignmentId]` 缓存，`staleTime` = 最小 `expiresAt` − 60s，提交成功后 invalidate；cache-miss / 批量失败回退单媒体 access 或单附件 access。

原作业版本：`GET /api/admin/assignments/:assignmentId/versions/:versionId`（`assignments.read` + 课程对象权限）返回只读版本（`name, versionNo, contentDoc, changeNote, attachments(含 media_asset 元数据), createdAt`），供批改页新标签打开。`GET /api/admin/submissions/:submissionId`（`submissions.read` + 课程对象权限）返回提交详情（含 `contentDoc, documentSchemaVersion, attachments, latestReview`）。

媒体删除：管理媒体删除继续返回 `409 RESOURCE_IN_USE`，引用检查已覆盖 `assignment_version_attachment`（草稿/发布/历史版本）与 `submission_attachment`。未绑定且过期的作业媒体由 media worker 每日自动清理（软删除并尽力删除对象，幂等、可重试、失败可观测），不依赖外部 cron。

作业域媒体删除与取消（`docs/specs/assignment-media-lifecycle-fix-v1.md` §4.1/§4.5）：

- `DELETE /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId`（`assignments.write` + 课程对象权限 + Origin）：仅允许删除未被任何版本/提交引用的作业媒体（`image/video/attachment` 三种 kind）。事务内**先对 `media_asset` 行加 `FOR UPDATE`**，锁内依次校验作业作用域（assignment 查询不含 `deletedAt` 过滤，作业软删后仍可清理）、上传会话作用域、归属（非管理员只能删本人上传，返回 `404 NOT_FOUND`；`media.write` 管理员可删作业作用域内任意未绑定资产）、active job（存在返回 `409 MEDIA_ASSET_BUSY`）与引用（命中返回 `409 RESOURCE_IN_USE`）；随后软删资产、会话置 `cancelled`、写审计 `assignment.media.delete`。事务提交后补偿清理对象存储，失败写 `systemAlert` 并返回 `503 MEDIA_STORAGE_CLEANUP_FAILED`。重复删除幂等成功；删除后立即移出 in-flight 配额。
- `DELETE /api/me/assignments/:assignmentId/media/:assetId`（学员本人 + Origin + `assertLearnerAssignmentMediaScope`）：语义同上，仅允许 `ownerUserId === 本人` 且未绑定资产。
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId/cancel-processing`（`assignments.write` + 课程对象权限 + Origin）：作业域管理端取消处理中视频，复用 `cancelProcessingMediaAssetInTransaction`，语义与学员端 cancel-processing 一致；非管理员只能取消本人上传。
- 删除作业（`DELETE /api/admin/assignments/:assignmentId`）在事务内级联释放“无提交历史版本”的 `assignment_version_attachment` 行（审计记录 `releasedMediaCount`）；有提交历史的版本保留附件行（学员历史题目图片保持可用），提交引用媒体仍返回 `409 RESOURCE_IN_USE`。

## 线下课程订单

- `GET /api/admin/course-orders`：支持 `status, userId, courseId` 白名单筛选和通用分页。
- `POST /api/admin/course-orders`：只能创建 `pending`，请求体为 `{ userId, courseId, amountCents, paymentMethod, externalTradeNo?, accessDays }`。`accessDays` 必须是 `1..36500` 的整数；超出范围返回 `400 COURSE_ORDER_INVALID`。重复 `externalTradeNo` 返回 `409 COURSE_ORDER_EXTERNAL_TRADE_CONFLICT`。
- `POST /api/admin/course-orders/:orderId/confirm`
- `POST /api/admin/course-orders/:orderId/cancel`
- `POST /api/admin/course-orders/:orderId/refund`

不使用通用 SaaS 订单接口。一张课程订单只对应一个用户和一门课程，课程订单字段包含 `id, orderNo, userId, courseId, amountCents, status, paymentMethod, externalTradeNo, accessDays, createdBy, confirmedBy, paidAt, cancelledAt, refundedBy, refundedAt, createdAt, updatedAt`。订单只允许 `restricted` 且已发布课程，创建时服务端强制写入 `pending`。

状态机固定为：

```text
pending --confirm--> paid --refund--> refunded
pending --cancel---> cancelled
```

确认收款和整单退款需要当前密码；确认、取消、退款都执行 Origin 校验、状态条件更新、事务和审计。确认收款在同一事务中追加一条 `sourceType=order, sourceId=orderId` 的课程访问资格；整单退款只撤销这条对应资格，不影响人工资格或其他订单资格。重复确认、取消或退款不得创建第二条订单资格或退款副作用，已完成的相同终态请求返回现状。

## 媒体与附件

当前媒体基础模型状态：`VERIFIED`。

Worker 状态：`FROZEN / IMPLEMENTED`；HLS 和播放 API 状态：`FROZEN / IMPLEMENTED`。

管理媒体上传（image/video）已实现，状态：`FROZEN / IMPLEMENTED`。
客户端必须使用下列正式上传 API；不提供通用兼容上传端点。

已实现接口状态：`FROZEN / IMPLEMENTED`。

- `POST /api/admin/media-assets`（image/video 流程）
- `POST /api/me/images`

以下管理媒体查询、修改、删除和任务接口实现状态：`FROZEN / IMPLEMENTED`。

- `GET /api/admin/media-assets`
- `GET/PATCH/DELETE /api/admin/media-assets/:assetId`
- `POST /api/admin/media-assets/:assetId/cancel-processing`
- `GET /api/admin/media-jobs`
- `GET /api/admin/media-jobs/:jobId`
- `POST /api/admin/media-jobs/:jobId/retry`

播放与附件下载授权接口实现状态：`FROZEN / IMPLEMENTED`。

- `POST /api/admin/media-assets/:assetId/playback-token`
- `GET /api/admin/media-playback/:playbackToken/manifest.m3u8`
- `POST /api/me/assignment-version-attachments/:attachmentId/access`
- `POST /api/admin/courses/:courseId/assignments/:assignmentId/assignment-version-attachments/:attachmentId/access`
- `POST /api/me/submission-attachments/:attachmentId/download-token`
- `POST /api/admin/submission-attachments/:attachmentId/download-token`

### 管理媒体上传

`POST /api/admin/media-assets` 需要 `media.write`、同源 Origin 和 `Idempotency-Key`，使用 `multipart/form-data`，字段固定为 `file, kind, title`。`kind` 只允许 `image/video`，`title` trim 后为 `1..200` 字符并拒绝控制字符和 HTML 标签；客户端不得提交 Bucket、对象 Key、状态、创建者或 MIME 探测结果。

- `image` 只允许 JPEG、PNG、GIF、WebP，最大 50 MB，服务端固定写入 `public-assets`。扫描和 R2 写入成功后同步成为 `ready`，返回 HTTP `201`。
- `video` 只允许 MP4 或 WebM，最大 5 GB，必须有有效 `Content-Length`，服务端固定写入 `private-business`。完成临时落盘、真实 MIME、ClamAV、FFprobe 和源文件 R2 写入后，在一个数据库事务中创建 `media_asset(processing)` 与 `media_job(pending)`，返回 HTTP `202`；请求不等待 FFmpeg。每次 Worker 尝试写入包含 `jobId + attempt` 的独立 HLS generation；只有 GET 远端 manifest 并确认源对象、manifest 和其引用的全部分片后才转为 `ready`。
- 管理媒体新视频必须使用上方 `/api/admin/media-assets/video/*` JSON 直传接口；旧 `POST /api/admin/media-assets` multipart 视频入口仅作为迁移期兼容面，不能作为新客户端路径，稳定后按发布计划禁用。新直传路径不解析视频 multipart body。
- 所有文件流式写入临时文件并同步计算 SHA-256，禁止完整读入内存。ClamAV 不可用或超时统一 fail closed，不上传 R2、不创建可用资产。
- V1 全局最多同时接收 1 个视频上传，图片和附件合计最多 4 个；槽位使用 PostgreSQL 带过期时间的租约。超限返回 `429 MEDIA_UPLOAD_BUSY` 和 `Retry-After`。
- 视频开始接收前必须确认临时卷可用空间不少于请求体大小加 16 GB（media-worker-size-budget-v1 §3.5）；不足返回 `503 MEDIA_TEMP_STORAGE_UNAVAILABLE`。multipart body 接收租约为 60 分钟（`MEDIA_UPLOAD_LEASE_TTL_MS`，§3.6），finalize 之后的 ClamAV 扫描与对象上传不受租约约束。

成功 data 固定为：

```json
{
  "asset": {
    "id": "asset-id",
    "kind": "video",
    "title": "课程视频",
    "status": "processing",
    "originalName": "lesson.mp4",
    "mimeType": "video/mp4",
    "sizeBytes": 1000,
    "durationSeconds": 600,
    "createdBy": "user-id",
    "publicUrl": null,
    "errorCode": null,
    "errorMessage": null,
    "createdAt": "2026-07-19T12:00:00.000Z",
    "updatedAt": "2026-07-19T12:00:00.000Z"
  },
  "job": {
    "id": "job-id",
    "assetId": "asset-id",
    "kind": "transcode",
    "status": "pending",
    "attempts": 0,
    "errorCode": null,
    "errorMessage": null,
    "startedAt": null,
    "finishedAt": null,
    "createdAt": "2026-07-19T12:00:00.000Z"
  }
}
```

图片响应的 `job` 固定为 null，`publicUrl` 为公开自定义域名 URL；视频和任何私有资源的 `publicUrl` 固定为 null。任何响应都不得包含 `bucketClass, sourceKey, manifestKey, leaseOwner` 或永久私有 URL。

`Idempotency-Key` 按“用户 + endpoint + key”保留 24 小时。相同文件 hash 与元数据重复提交返回首次成功的 HTTP 状态和 data；首次请求仍在处理时返回 `409 MEDIA_UPLOAD_IN_PROGRESS`；同一 key 用于不同文件或元数据返回 `409 IDEMPOTENCY_CONFLICT`。失败请求允许使用同一 key 重新发起，已产生的临时文件和不完整 R2 对象必须先补偿清理。

### 已登录用户公开图片

`POST /api/me/images` 用于头像、工单内联图片等需要稳定公开 URL 的已登录用户场景。要求 active Cookie Session、同源 Origin 和 `Idempotency-Key`，`multipart/form-data` 字段固定为 `file, kind=image, title`。该路径与管理图片共用流式临时落盘、文件签名 MIME 检测、50 MB 限制、ClamAV fail-closed、上传槽位和幂等管线；只允许 JPEG、PNG、GIF 和 WebP，明确禁止 SVG。返回结构与管理图片响应一致，`job=null`，不暴露对象 Key。

### 媒体查询、修改、删除和任务

`GET /api/admin/media-assets` 需要 `media.read`，支持 `page, pageSize, kind=image|video, status=processing|ready|failed, createdBy`，按 `createdAt DESC, id DESC` 排序。管理员可读取全部；教师只能读取自己创建的资产，以及当前负责课程已引用资产的只读元数据。列表元素与上传响应中的 asset 字段一致。

`GET /api/admin/media-assets/:assetId` 使用相同对象级权限。课程转码视频在返回详情前会重新确认真实 HLS 对象；确认对象缺失或 manifest 非法时返回 `status=failed`、错误原因和可重试任务历史，不继续返回 `ready`。临时对象存储故障返回 `MEDIA_STORAGE_UNAVAILABLE`，不把资产误降为 `failed`。`PATCH` 需要 `media.write` 和同源 Origin，请求体只接受 `{ title }`；教师只能修改自己创建的资产。DELETE 需要 `media.write`，教师只能删除自己创建的资产；任何课程小节、案例、站点内容、团队、品牌、社交账号或 submission attachment 正在引用时返回 `409 RESOURCE_IN_USE`，processing 或有 active job 时返回 `409 MEDIA_ASSET_BUSY`，并发状态变化返回 `409 MEDIA_STATE_CONFLICT`。删除与重试先锁定同一资产行，软删除资产不得留下 active job。无引用时先软删除并写 `media.asset_deleted` 审计，再同步删除 source 与该资产完整 HLS 前缀；对象清理失败返回 `503 MEDIA_STORAGE_CLEANUP_FAILED` 并写 critical 告警，重复 DELETE 会幂等重试，Worker 也会每日重试软删除资产的对象清理。

`GET /api/admin/media-jobs` 需要 `media.read`，支持 `page, pageSize, status=pending|running|succeeded|failed, kind=transcode|video-scan, assetId`。`assetId` trim 后最长 191 字符，非法白名单值返回 `400 VALIDATION_ERROR`。列表按 `createdAt DESC, id ASC` 稳定排序，元素字段与单任务详情一致且不暴露 `leaseOwner`。管理员可读取全部任务；教师仅能读取自己创建的资产或其当前负责课程已引用资产的任务。

`GET /api/admin/media-jobs/:jobId` 需要 `media.read` 并继承资产对象权限，返回 `id, assetId, kind, status, attempts, leaseExpiresAt, errorCode, errorMessage, startedAt, finishedAt, createdAt, updatedAt`，不返回 `leaseOwner`。`POST /api/admin/media-jobs/:jobId/retry` 需要 `media.write`、同源 Origin 和相同对象权限，只允许最终 failed 的 job；在事务中将 failed asset 改为 processing、清空旧 `manifest_key` 并创建新的 pending replacement job，不覆盖旧 job。旧 generation 由原 job 历史和路径可追踪，资产删除时按完整 HLS 前缀清理。若已有 pending/running job，返回 HTTP `200` 当前 active job；其他状态返回 `409 MEDIA_JOB_STATE_CONFLICT`。人工重试写 `media.job_retried` 审计，快速重复请求不会创建重复任务。

`POST /api/admin/media-assets/:assetId/cancel-processing` 需要 `media.write` 和同源 Origin，请求体 `{ reason? }`。仅接受 `processing` 的资产：事务内将 active `media_job`（pending/running）置终态 `failed + MEDIA_JOB_CANCELLED` 并清空租约/`nextAttemptAt`（**不进入自动重试**），资产置 `failed + MEDIA_JOB_CANCELLED` 并清 `manifestKey`，写 `media.video.cancel_processing` 审计，再复用 `deleteMediaAssetStorage` 同步删除源对象与已上传 HLS 对象（失败写 critical 告警并返回 `503 MEDIA_STORAGE_CLEANUP_FAILED`，重复取消幂等重试）。已 `failed + MEDIA_JOB_CANCELLED` 时重复取消返回成功（幂等）；`ready` 或其他终态返回 `409 MEDIA_STATE_CONFLICT`。作业端 `POST /api/me/assignments/:assignmentId/media/:assetId/cancel-processing` 同语义（`{ reason? }`），仅允许本人 `ownerUserId` 的作业视频资产；在途 Worker 因租约续租失败最迟 30 秒内中止本地转码并清理 workDir。

`POST /api/admin/media-assets/:assetId/playback-token` 需要 `media.read`、同源 Origin 和对象权限，仅允许真实 HLS 对象完整的 ready 视频，返回 10 分钟 `{ playbackToken, manifestUrl, expiresAt }`；processing/failed 或确认对象缺失统一返回 `409 MEDIA_NOT_READY`，不签发无效播放结果。确认性对象损坏会把资产和追加的失败任务历史一并收敛为 `failed`；临时对象存储故障返回 `MEDIA_STORAGE_UNAVAILABLE` 且不修改资产状态。manifest 路径为 `GET /api/admin/media-playback/:playbackToken/manifest.m3u8`，必须携带同一用户有效 Cookie Session 并重新执行权限检查；学员和公开案例播放接口执行相同的真实对象确认，已软删除资产不能签发或读取播放结果。

### 学员附件

`POST /api/me/assignment-version-attachments/:attachmentId/access` 用于读取作业版本附件。请求体为空，要求 active Cookie Session、同源 Origin；当 `email_verification_enabled=true` 时还要求已验证邮箱，关闭时 active 未验证用户也可按课程授权读取。成功返回双 URL（作业案例附件预览与播放规格 v1）：

```json
{
  "code": 0,
  "data": {
    "inlineUrl": "…",
    "downloadUrl": "…",
    "expiresAt": "…",
    "mimeType": "video/mp4",
    "kind": "video",
    "type": "video"
  }
}
```

- `inlineUrl`：COS 预签名、无 `Content-Disposition: attachment` 头，浏览器内联/播放，支持 Range；`downloadUrl`：保留 `attachment` 头，触发下载。两者同 TTL（10 分钟）、同签发。
- `kind`：以 `media_asset.kind` 为准（`image|video|attachment`）；`type` 为旧契约字段（值为 `assignmentVersionAttachment.type`，`image|video|attachment`），**保留但已标记 deprecated**（兼容既有 API.md/TS 类型），新增字段统一以 `kind` 为准。`mimeType` 来自 `media_asset.mime_type`。

- 当前发布版本附件：免费课程用户，或持有有效 restricted 课程资格的用户可访问。
- 历史版本附件：只有当前用户存在绑定同一 `assignmentVersionId` 的历史提交时可访问，资格失效后仍保留该历史读取语义。
- 草稿版本、他人提交和不属于当前发布课程的附件统一拒绝；不得返回永久 R2 URL，也不得提供裸 `media_asset` 查询/下载接口。

### 管理端作业附件预览

`POST /api/admin/courses/:courseId/assignments/:assignmentId/assignment-version-attachments/:attachmentId/access` 用于管理端/教师预览、播放与下载作业案例附件。要求 `assignments.read` + 课程对象权限、同源 Origin；附件必须属于该课程作业，且 asset `status='ready'`、未删除。管理端**不受章节解锁/`availableFrom` 限制**（教师管理视角，与学员端 LESSON_LOCKED 语义不同）。限流 key `attachment-access:{userId}`，默认 300 次/小时（可通过 `ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT` 覆盖）。成功返回结构与学员端单附件 access 一致（双 URL + `expiresAt/mimeType/kind` + deprecated `type`），R2 地址有效期 10 分钟。

`POST /api/me/submission-attachments/:attachmentId/download-token` 和 `POST /api/admin/submission-attachments/:attachmentId/download-token` 请求体为空，成功返回 `{ downloadUrl, expiresAt }`，R2 URL 有效期 10 分钟并设置安全的下载文件名。`/api/me` 只允许 submission 所有者下载，资格结束后仍按历史提交读取语义允许；`/api/admin` 需要 `submissions.read`，管理员可全局访问，教师必须仍负责对应课程。不得提供裸 `media_asset` 通用下载接口。

### 上传和播放错误

- `400`：`MEDIA_KIND_INVALID, MEDIA_TITLE_INVALID, MEDIA_MIME_MISMATCH, MEDIA_MIME_UNKNOWN, MEDIA_VIDEO_STREAM_MISSING, MEDIA_DURATION_INVALID, PLAYBACK_TOKEN_INVALID, ASSIGNMENT_MEDIA_INVALID, ASSIGNMENT_MEDIA_LIMIT, ASSIGNMENT_UPLOAD_SESSION_INVALID, MEDIA_UPLOAD_SESSION_INVALID`。
- `403`：`FORBIDDEN, ASSIGNMENT_MEDIA_FORBIDDEN, COS_UPLOAD_FORBIDDEN`。
- `409`：`ASSIGNMENT_MEDIA_NOT_READY, ASSIGNMENT_UPLOAD_SESSION_EXPIRED, ASSIGNMENT_UPLOAD_CONFIRM_MISMATCH, MEDIA_UPLOAD_SESSION_EXPIRED, MEDIA_UPLOAD_CONFIRM_MISMATCH, IDEMPOTENCY_CONFLICT, MEDIA_UPLOAD_IN_PROGRESS, MEDIA_NOT_READY, MEDIA_ASSET_BUSY, MEDIA_JOB_STATE_CONFLICT, MEDIA_STATE_CONFLICT, RESOURCE_IN_USE, ATTACHMENT_PENDING_LIMIT`。
- `413`：`MEDIA_SIZE_LIMIT`。
- `422`：`MEDIA_MALWARE_DETECTED, MEDIA_INFECTED`。
- `429`：`MEDIA_UPLOAD_BUSY, ATTACHMENT_RATE_LIMITED`。
- `500`：`ASSIGNMENT_UPLOAD_SESSION_CREATE_FAILED, MEDIA_UPLOAD_SESSION_CREATE_FAILED, MEDIA_JOB_CREATE_FAILED`。
- `503`：`MEDIA_SCAN_UNAVAILABLE, MEDIA_TEMP_STORAGE_UNAVAILABLE, MEDIA_STORAGE_UNAVAILABLE, MEDIA_STORAGE_CLEANUP_FAILED, MEDIA_FFPROBE_UNAVAILABLE, MEDIA_DISK_SPACE_UNAVAILABLE, COS_STS_UNAVAILABLE`。

完整处理、租约、HLS、清理和容量语义见 [MEDIA.md](./MEDIA.md)。

## 服务配置

服务配置接口均禁止缓存。读取需要 `settings.read`，写入需要 `settings.write` 和同源 Origin。

`GET /api/admin/config` 返回后端注册表定义的固定 Schema：`{ tabs, groups, settings, values }`。`tabs/groups/settings` 描述页签、分组和字段，`values` 只包含注册表中的可管理键及默认值，不枚举任意环境变量或数据库键。`POST /api/admin/config` 请求体为固定键的字符串键值对；未注册键、基础设施保护键或非字符串值返回 `400 VALIDATION_ERROR`。

`GET /api/admin/config/custom` 返回 `[{ key, value }]`。`POST /api/admin/config/custom` 请求体固定为 `{ configs: [{ key, value }] }`，用该集合原子替换全部自定义配置；缺少 `configs` 数组不得视为清空。自定义键只允许字母、数字及 `_ . : -`，不得重复或覆盖固定键、环境变量键和保护键。

固定配置变更与 `config.fixed_updated` 审计、自定义配置整体替换与 `config.custom_replaced` 审计均在同一个数据库事务中提交。审计只记录 `changedKeys, existingKeys, removedKeys, secretKeys` 等键名元数据。密码、Token、API Key、Private Key 等敏感值写入时加密，读取时脱敏；敏感值明文不进入响应或审计记录。

## 审计、告警与导出

当前阶段 6 审计、告警和 CSV 状态：`VERIFIED`。商务留言状态：`FROZEN / IMPLEMENTED`。

### 审计查询

`GET /api/admin/audit-logs` 需要 `audit.read`，只允许 `admin` 角色访问，使用通用分页。支持以下白名单筛选：`action`、`resourceType`、`resourceId`、`actorId`、`from`、`to`；时间为 ISO 8601 UTC，`from` 包含、`to` 不包含。结果按 `createdAt DESC, id DESC` 稳定排序，元素返回 `id, actorId, action, resourceType, resourceId, beforeJson, afterJson, ip, userAgent, createdAt`。审计没有修改和删除 API。

### 系统告警

- `GET /api/admin/alerts`：需要 `alerts.read`，使用通用分页；筛选为 `status=open|resolved`、`severity=info|warning|critical`、`type=backup_failure|worker_heartbeat|media_failure|capacity_threshold|inquiry_notification_failure`，并支持 `from/to` 检测时间筛选。
- `POST /api/admin/alerts/:alertId/resolve`：需要 `alerts.write` 和同源 Origin；将 `open` 告警写为 `resolved` 并记录 `resolvedBy/resolvedAt`。重复解决已是 `resolved` 的告警返回当前状态，不重复写副作用；不存在返回 `404 NOT_FOUND`，非法状态返回 `409 ALERT_STATE_CONFLICT`。

告警响应包含 `id, type, severity, status, message, detectedAt, resolvedBy, resolvedAt`。告警由系统 service、备份、Worker、容量检查或留言通知失败创建，Dashboard 没有创建告警 API。

### 当前筛选 CSV

`GET /api/admin/exports/audit-logs.csv` 需要 `exports.read`。筛选字段与审计查询一致，可选 `limit`，范围为 `1..10000`，默认 `10000`。响应不使用 JSON envelope，返回 `text/csv; charset=utf-8` 和附件文件名 `audit-logs.csv`；固定列为 `id,actorId,action,resourceType,resourceId,beforeJson,afterJson,ip,userAgent,createdAt`。CSV 单元格统一转义并防止公式注入；导出不包含密码、Session、R2 Secret、私有签名地址或敏感配置。每次导出自身写入 `audit.export` 审计。

以上接口错误码包括 `AUDIT_INVALID`、`ALERT_INVALID`、`ALERT_STATE_CONFLICT` 和 `EXPORT_INVALID`。

### 对象存储容量运维

生产环境可由外部 scheduler 每 30 分钟调用一次性 `storage:capacity` 命令，分页执行对象存储 `ListObjectsV2`，按三个 Bucket 及 `media/、assignment-media/、attachments/、postgres/` 前缀汇总后新增一条 `storage_capacity_snapshot`。采集失败不得写入零值或覆盖旧快照，只生成或更新脱敏 `capacity_threshold` 告警。容量快照不通过公开或教师可见接口暴露，仅由管理员系统状态监控接口 `GET /api/admin/operations/status` 只读展示最近一条，不作为媒体上传前置条件。

### 系统状态监控

`GET /api/admin/operations/status` 与 `GET /api/admin/operations/media` 状态：`FROZEN / IMPLEMENTED`（V1 只含真实项目数据）。两个接口都要求权限码 `operations.read`，并强制调用者拥有真实 `admin` 系统角色（`requireAdminPermission`，先过管理角色门禁再按权限码鉴权，最后确认系统 admin 角色）；教师、学员和仅有自定义角色附加权限的账号均不可访问。响应设置 `Cache-Control: no-store`，监控数据不得进入浏览器缓存。

- `status` 返回 `{ collectedAt, app, database, media, worker, capacity, alerts }` 六个独立分区；每个分区固定包含 `ok, source, collectedAt`，失败分区包含 `error`，需要时效的分区包含 `stale`。任一数据源失败不影响其他分区，禁止用假值填充失败分区。
  - `app`：`alive`（处理请求即存活）、`ready`（镜像 `/health/ready` 检查：`AUTH_SECRET`、媒体临时目录可写、数据库探测）、`readyIssues`、`version`（`BUILD_REVISION`）、`nodeVersion`、`startedAt` 与 `uptimeSeconds`（进程启动时间与运行时长）。
  - `database`：`connected`、`probeMs`（真实连接探测耗时）、`currentConnections`（PostgreSQL `pg_stat_activity` / MySQL `Threads_connected`）、`maxConnections`（`SHOW max_connections` / `@@max_connections`）、`poolLimit`（应用 `DB_MAX_CONNECTIONS`）；统计查询失败时对应字段为 `null` 并附 `connectionStatsUnavailable` 原因，不以单次 `SELECT 1` 冒充完整数据库监控。
  - `media`：`media_job` 全量状态计数与最近 24 小时计数（pending/running/succeeded/failed）、`stuckCount`（running 且租约已过期）、`failedCount`。
  - `worker`：`worker_heartbeat` 最近一条 `workerName/workerId/lastSeenAt/stale`，心跳 90 秒未更新判为过期。
  - `capacity`：`storage_capacity_snapshot` 最近一条分桶字节、业务/总量与占比、`remainingBytes`（预算总量 - 已用总量）与 `remainingRatio`（1 - 总量占比），1 小时未采集判为过期；尚无快照时 `remainingBytes/remainingRatio` 为 `null`，仍返回 `reason` 不报错。
  - `alerts`：`system_alert` 未解决总数与按严重级计数、最近 5 条未解决告警（`id/type/severity/message/detectedAt`）。
- `media` 返回 `{ collectedAt, source, statusCounts, last24h, stuckJobs, failedJobs }`；`stuckJobs` 为 running 且租约已过期任务（最多 20 条），`failedJobs` 为最近失败任务（最多 20 条），均不暴露 `leaseOwner`。

### AI Hot RSS 同步与公开读取

`pnpm ai-hot:sync` 从 `https://aihot.virxact.com/feed.xml`（可用 `AI_HOT_RSS_URL` 覆盖）拉取 AI Hot RSS，解析 title/description/link/image/发布日期后写入现有 `post` 表（不新增表、不迁移）：`type='ai-hot'`、`status='published'`、`slug='ai-hot-' + md5(link)`（确定性判重，重复运行幂等跳过）、`createdAt/updatedAt` 用条目发布日期、`categories` 复用为原文链接（仅 ai-hot 类型使用）、`content` 存原始 HTML 摘要。写入者为现有系统 admin 账号（`user_role` + `role` 查首个 admin，不硬编码 uuid）；找不到 admin、网络/解析失败或条目为空时打印明确错误并以非零退出码结束，不写入任何数据、不影响已有数据。

`GET /api/public/ai-hot-post`：公开读取最新一条已发布 ai-hot 资讯，返回冻结契约 `{ id, title, description, publishedAt, url }`（`publishedAt` 为条目发布日期 ISO，`url` 为原文链接）；没有已发布数据时返回 `404 NOT_FOUND`，响应带 `PUBLIC_CONTENT_CACHE_HEADERS` 公共缓存头，无需登录、无管理权限要求。

`GET /api/public/ai-hot-posts`：公开读取最新最多三条已发布 ai-hot 资讯，返回上述契约数组，按 `publishedAt` 倒序排列；没有已发布数据时返回空数组，响应带 `PUBLIC_CONTENT_CACHE_HEADERS` 公共缓存头，无需登录、无管理权限要求。学院页的 AI 资讯展板使用此接口。
