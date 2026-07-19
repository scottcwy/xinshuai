# 后端 API 规格

> 本文档是 Dashboard、`/learn` 和公开官网之间的唯一 API 契约。未标记实现状态的目标接口默认为 `REQUIRED / PLANNED`。

## 通用契约

### 阶段 0 状态：`VERIFIED`

- 统一成功/失败 envelope、稳定字符串错误码和 HTTP 状态映射已实现。
- 分页输出已固定为 `{ items, total, page, pageSize }`，默认 `page=1/pageSize=20`，最大 `pageSize=100`。
- `/api/auth/token`、`/api/config/public`、`/api/user/*` 和权限码写 API 已移除。
- 写请求 Origin 校验工具和后端契约测试已建立；阶段 1 的身份与 RBAC 写路由已接入。

### 阶段 1 状态：`VERIFIED`

- better-auth 邮箱认证强制验证邮箱，注册不再依赖邀请码；管理 API 只接受活动且已验证的 Cookie Session。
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

better-auth 负责邮箱注册、强制邮箱验证、登录、退出、密码重置和 Session。V1 不使用邀请码门槛，不提供自助注销。

当前身份补齐切片状态：`FROZEN / IMPLEMENTED`。以下 `/api/me/*` 接口统一要求 active、`emailVerified=true` 的 better-auth Cookie Session；未验证用户只能调用 better-auth 的验证和重发验证流程。认证失败统一返回 `401 UNAUTHORIZED`。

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

以下接口先通过管理角色门禁，再按权限码鉴权：用户读取要求 `users.read`，状态修改要求 `users.write`。

- `GET /api/admin/users` 支持 `page, pageSize, search, isActive, emailVerified, roleId`。`search` trim 后最大 100 字符且只匹配 name/email；排序固定为 `createdAt DESC, id DESC`，V1 不开放客户端排序。后端必须先分页用户，再用第二条批量查询加载本页角色，禁止逐用户 N+1。
- `GET /api/admin/users/:userId` 返回单个用户详情。
- 列表项和详情字段固定为 `id, name, email, emailVerified, isActive, image, createdAt, updatedAt, roles`。`roles` 只包含有效角色的 `roleId, roleName, roleTitle, expiresAt`；不返回密码、Session、IP、UTM、locale、tags、订单或资格聚合。
- `PATCH /api/admin/users/:userId/status` 请求体固定为 `{ isActive, currentPassword }`，要求同源 Origin 和操作人当次密码。不存在返回 `404 USER_NOT_FOUND`，非法请求返回 `400 USER_STATUS_INVALID`。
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

`PUT /api/admin/roles/:roleId/permissions` 请求体为 `{ permissionIds, currentPassword }`；`PUT /api/admin/users/:userId/roles` 请求体为 `{ roleIds, currentPassword }`。角色删除、权限映射和用户角色替换都在服务层执行，不能由 Dashboard 绕过。V1 的角色权限 PUT 在事务内使用 last-write-wins 完整替换集合，撤销受影响用户 Session，并记录 `role.permissions_changed` 的 before/after 审计；Dashboard 成功后必须重新 GET，不新增 role version 字段。

`admin/teacher` 的权限集合由代码注册并在初始化时同步，不能通过 API 修改；对系统角色执行权限 PUT 返回 `409 SYSTEM_ROLE_IMMUTABLE`。需要给教师额外权限时，为用户附加自定义角色。

修改自定义角色权限、删除角色、移除 `admin` 角色是高风险操作。系统必须阻止删除最后一名有效管理员。权限码无 POST/PATCH/DELETE API。普通 GET 不写审计。

### 当前用户有效权限

`GET /api/me/permissions` 状态：`FROZEN / IMPLEMENTED`。接口要求 active、`emailVerified=true` 的 Cookie Session，不要求管理角色；普通 User 也返回 HTTP `200`。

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

## 公开内容与留言

- `GET /api/public/site-config`
- `GET /api/public/home-content`
- `GET /api/public/courses`
- `GET /api/public/courses/:courseId`
- `GET /api/public/portfolio`
- `GET /api/public/portfolio/:caseId`
- `GET /api/public/team`
- `GET /api/public/brands`
- `GET /api/public/social-accounts`
- `POST /api/public/inquiries`

公开接口只返回已发布且未删除的中文内容。课程详情只返回公开介绍和目录摘要，不返回受限小节、作业答案或私有媒体地址。留言接口需要限流、参数校验和短时间去重。

### 公开课程目录

当前纵向切片状态：`VERIFIED`。

`GET /api/public/courses?page=1&pageSize=20` 使用通用分页 envelope，只返回
`isPublished=true` 且未软删除的课程，按 `sortOrder ASC, id ASC` 稳定排序。列表元素字段固定为
`id, title, category, excerpt, coverAssetId, accessPolicy`；`accessPolicy` 只能为
`free/restricted`。`coverAssetId` 仅为公开资源实体 ID，接口不返回 URL。

`GET /api/public/courses/:courseId` 只返回已发布课程的公开介绍和目录摘要：

```json
{
  "id": "course-id",
  "title": "课程标题",
  "category": "分类",
  "excerpt": "公开简介",
  "coverAssetId": null,
  "accessPolicy": "restricted",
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

目录摘要不包含小节描述、`contentHtml`、`assignmentId`、作业答案、`videoAssetId`、
`accessDays`、永久媒体 URL、HLS 地址或播放 token。不存在、未发布或已软删除的课程统一返回
`404 NOT_FOUND`，不向公开调用方暴露草稿存在性。

## 站点内容管理

当前纵向切片状态：`IMPLEMENTED`。Key 白名单、草稿版本、发布历史、乐观锁、审计和回滚密码校验已接入；字段级固定 JSON Schema 仍为 `PLANNED`，本切片只接受结构化 JSON 对象，不擅自定义 Dashboard 字段。

- `GET /api/admin/site-content/:key`
- `PUT /api/admin/site-content/:key/draft`
- `GET /api/admin/site-content/:key/preview`
- `POST /api/admin/site-content/:key/publish`
- `GET /api/admin/site-content/:key/versions`
- `POST /api/admin/site-content/:key/rollback`

`key` 只允许 `site-config` 和 `home-content`。更新草稿、发布和回滚都提交当前 `version`，冲突返回 `409 VERSION_CONFLICT`。发布和回滚写审计，回滚需要当前密码。

案例、团队、品牌和社交账号均使用 `/api/admin/{resource}` REST 接口。写入使用结构化 Schema，删除默认软删除，链接只允许 `https`。

## 课程、结构与教师

当前子切片状态：`IMPLEMENTED`。课程结构管理已覆盖课程、章节、小节、作业和 `free/restricted` 校验；课程发布会查询关联 `media_asset`，只有全部视频资产为 ready 才能发布。

- `/api/admin/courses`：课程列表与创建。
- `/api/admin/courses/:courseId`：课程详情、修改和软删除。
- `POST /api/admin/courses/:courseId/publish`
- `/api/admin/courses/:courseId/chapters`
- `/api/admin/chapters/:chapterId/lessons`
- `/api/admin/assignments`
- `GET/PUT /api/admin/courses/:courseId/teachers`（教师绑定 slice 已实现）

课程字段包含 `title, category, excerpt, content_html, cover_asset_id, access_policy, access_days, is_published, sort_order`，`access_policy` 只允许 `free/restricted`。教师对所有课程子资源的访问都必须验证 `course_teacher`。

发布课程要求结构有效；关联视频必须为 `ready`；需要人工批改的课程必须为 `restricted` 并至少绑定一名教师。

## 学习与进度

当前纵向切片状态：`VERIFIED`。本节已冻结并实现课程目录、本人小节读取和学习进度；播放 token 属于未冻结媒体 API，本切片不实现。

- `GET /api/me/courses`
- `GET /api/me/courses/:courseId`
- `GET /api/me/lessons/:lessonId`
- `PUT /api/me/lessons/:lessonId/progress`
- `GET /api/me/courses/:courseId/progress`
- `POST /api/me/lessons/:lessonId/playback-token`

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
      "coverAssetId": null,
      "accessPolicy": "free",
      "accessState": "available"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20
}
```

`accessPolicy` 只能是 `free` 或 `restricted`；`accessState` 只能是 `available` 或 `historical`。列表只返回已发布课程：已验证邮箱用户可以看到免费课程；受限课程需要有效资格，资格过期或撤销但存在本人历史进度时以 `historical` 返回。`historical` 课程只能读取本人进度，不能读取受限内容。

### 课程与小节详情

`GET /api/me/courses/:courseId` 成功返回：

```json
{
  "id": "course-id",
  "title": "课程标题",
  "category": "分类",
  "excerpt": "公开简介",
  "coverAssetId": null,
  "accessPolicy": "restricted",
  "chapters": [
    {
      "id": "chapter-id",
      "title": "章节标题",
      "sortOrder": 0,
      "lessons": [
        {
          "id": "lesson-id",
          "title": "小节标题",
          "description": "小节说明",
          "assignmentId": null,
          "isRequired": true,
          "sortOrder": 0
        }
      ]
    }
  ]
}
```

`GET /api/me/lessons/:lessonId` 成功返回：

```json
{
  "id": "lesson-id",
  "chapterId": "chapter-id",
  "title": "小节标题",
  "description": "小节说明",
  "assignment": null,
  "videoAssetId": null,
  "isRequired": true,
  "sortOrder": 0
}
```

`assignment` 非空时包含 `{ id, name, contentHtml, contentText }`。接口不得返回永久 R2 URL、HLS 地址或播放 token。免费课程要求已验证邮箱；受限课程详情和小节内容要求有效资格。课程或小节软删除返回 `404 NOT_FOUND`，未发布课程返回 `409 COURSE_NOT_PUBLISHED`，历史受限课程内容读取返回 `403 COURSE_ACCESS_REQUIRED`。

### 学习进度

`PUT /api/me/lessons/:lessonId/progress` 请求体至少包含一个字段：

```json
{
  "completed": true,
  "positionSeconds": 120
}
```

`completed` 为可选 boolean；`positionSeconds` 为可选非负整数秒。提交位置时，服务端从关联媒体资产读取 `durationSeconds`；已知时必须满足 `positionSeconds <= durationSeconds`，未知时只接受 `0`。`completed=true` 后不得被普通进度上报回退为 `false`。进度写入只允许当前用户自己的已发布课程，并在一个事务中更新相关进度记录。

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

`POST /api/me/lessons/:lessonId/playback-token` 的请求/响应字段和错误语义尚未在 MEDIA.md 冻结，保持 `PLANNED`，本切片不实现。

## 课程访问资格

当前阶段 5 资格与课程订单子切片状态：`VERIFIED`。人工资格流水、课程订单创建/确认/取消/退款及订单驱动资格已实现并通过后端契约测试、构建和迁移检查。阶段 4 已接入 `course_access_grant` 的只读有效资格查询；所有阶段 5 写入都追加独立记录，不能覆盖或删除历史。

- `GET /api/admin/courses/:courseId/access-grants`：按课程分页读取全部资格流水。
- `POST /api/admin/courses/:courseId/access-grants`：创建人工资格，只有 `restricted` 课程允许。
- `POST /api/admin/access-grants/:grantId/revoke`：撤销一条资格。
- `GET /api/me/course-access-grants`：分页读取当前用户自己的资格历史。

人工资格请求体为 `{ userId, days, reason }`。`days` 为正整数，`reason` 为必填且最多 2000 个字符；每次人工赠送生成独立 `sourceType=manual` 记录。新记录的 `startsAt` 为 `max(now, 当前用户该课程未撤销资格的最晚 expiresAt)`，`expiresAt` 为起点顺延 `days` 天。

资格响应包含 `id, courseId, userId, sourceType, sourceId, startsAt, expiresAt, grantedBy, reason, revokedAt, revokedBy, revokeReason, createdAt`。资格列表使用通用 `{ items, total, page, pageSize }` 分页，后台读取包含已撤销历史。

撤销请求体为 `{ reason, currentPassword }`。撤销只写入 `revokedAt, revokedBy, revokeReason`，不删除进度、提交或其他资格，并在同一事务内写审计。重复撤销返回 `409 ACCESS_GRANT_STATE_CONFLICT`；无效参数返回 `400 COURSE_ACCESS_GRANT_INVALID`。

- `GET /api/admin/course-orders`
- `POST /api/admin/course-orders`
- `POST /api/admin/course-orders/:orderId/confirm`
- `POST /api/admin/course-orders/:orderId/cancel`
- `POST /api/admin/course-orders/:orderId/refund`

订单创建、确认、取消和退款均已实现。订单列表支持 `status, userId, courseId` 白名单筛选和通用分页；创建只能产生 `pending`。确认收款和整单退款要求当次 `currentPassword`，并在同一事务内完成条件状态更新、对应资格写入/撤销和审计。错误码为 `COURSE_ORDER_INVALID`、`COURSE_ORDER_EXTERNAL_TRADE_CONFLICT` 和 `COURSE_ORDER_STATE_CONFLICT`。

## 作业、提交与批改

当前纵向切片状态：`VERIFIED`；提交、附件、批改的不可变核心和 API 已实现，restricted 新提交已在同一事务内读取有效 `course_access_grant`。资格和订单生命周期另见本节阶段 5 契约。

- `POST /api/me/assignments/:assignmentId/submissions`
- `GET /api/me/assignments/:assignmentId/submissions`
- `GET /api/admin/assignments/:assignmentId/submissions`
- `GET /api/admin/submissions/:submissionId/reviews`
- `POST /api/admin/submissions/:submissionId/reviews`

提交请求体：

```json
{
  "contentHtml": "<p>本次提交内容</p>",
  "attachmentAssetIds": ["ready-attachment-asset-id"]
}
```

- `contentHtml` 为必填非空字符串，服务端清洗后保存，最大 200000 字符。
- `attachmentAssetIds` 可选，只能引用当前用户拥有、`kind=attachment`、私有业务 Bucket 且状态为 `ready` 的媒体资产。
- 成功创建返回 HTTP `201` 和完整 `submission`，包含 `id, assignmentId, userId, attemptNo, contentHtml, submittedAt, attachments`；附件包含 `id, assetId, originalName, sizeBytes, createdAt`。
- 两个提交列表接口都使用 `{ items, total, page, pageSize }` 分页。免费课程和当前有有效资格的受限课程可读取本人列表；受限课程资格结束或撤销后，只有存在本人历史提交时才可读取历史提交、评分和反馈，没有本人历史提交时返回 `403 COURSE_ACCESS_REQUIRED`。无论资格状态如何，都不能新建提交。

批改请求体：

```json
{
  "grade": 0,
  "feedback": "反馈内容"
}
```

- `grade` 为必填 `0..100` 整数，`feedback` 为必填非空纯文本，最大 20000 字符。
- 每次批改生成新 `submission_review`，不更新或覆盖历史记录；当前结果取最新 `invalidated_at IS NULL` 记录。
- 批改者必须拥有 `submissions.review`，并通过课程对象级 `course_teacher` 校验；管理员可管理全部课程。
- `free` 课程禁止人工批改，返回 `FREE_COURSE_REVIEW_FORBIDDEN`；`restricted` 课程的新提交必须有有效课程访问资格，否则返回 `403 COURSE_ACCESS_REQUIRED`。资格流水由独立的 `course_access_grant` 生命周期维护，不能用通用订单或标签替代。
- 未认证返回 `401`，无对象权限返回 `403`，资源不存在返回 `404`，不可接受的课程状态返回 `409`。

## 线下课程订单

- `GET /api/admin/course-orders`：支持 `status, userId, courseId` 白名单筛选和通用分页。
- `POST /api/admin/course-orders`：只能创建 `pending`，请求体为 `{ userId, courseId, amountCents, paymentMethod, externalTradeNo?, accessDays }`。
- `POST /api/admin/course-orders/:orderId/confirm`
- `POST /api/admin/course-orders/:orderId/cancel`
- `POST /api/admin/course-orders/:orderId/refund`

不使用现有通用 SaaS `/api/admin/orders`。一张课程订单只对应一个用户和一门课程，课程订单字段包含 `id, orderNo, userId, courseId, amountCents, status, paymentMethod, externalTradeNo, accessDays, createdBy, confirmedBy, paidAt, cancelledAt, refundedBy, refundedAt, createdAt, updatedAt`。订单只允许 `restricted` 且已发布课程，创建时服务端强制写入 `pending`。

状态机固定为：

```text
pending --confirm--> paid --refund--> refunded
pending --cancel---> cancelled
```

确认收款和整单退款需要当前密码；确认、取消、退款都执行 Origin 校验、状态条件更新、事务和审计。确认收款在同一事务中追加一条 `sourceType=order, sourceId=orderId` 的课程访问资格；整单退款只撤销这条对应资格，不影响人工资格或其他订单资格。重复确认、取消或退款不得创建第二条订单资格或退款副作用，已完成的相同终态请求返回现状。

## 媒体与附件

当前媒体基础子切片状态：`VERIFIED`。`media_asset/media_job` Schema、三 Bucket Key policy、上传大小/MIME/ClamAV/FFprobe 边界、临时文件清理适配器和 service 层租约/重试校验已实现并通过 backend 契约测试；上传接口的请求/响应字段尚未在本契约中冻结，因此 `/api/admin/media-assets` 等接口仍为 `PLANNED`，本轮不新增路由。

上传 API 的冻结缺口：

- `POST /api/admin/media-assets` 的传输方式（multipart 字段名或原始流）、必填字段、`kind/title` 语义和成功响应是否包含 `assetId/jobId/status`。
- MIME、大小、ClamAV、FFprobe、R2 失败时的稳定错误码和 HTTP 状态映射。
- `GET /api/admin/media-assets` 的筛选字段、排序字段、分页输出和私有 Key 的返回规则。
- `PATCH/DELETE /api/admin/media-assets/:assetId` 的可变字段、引用检查、软删除语义和审计要求。
- `GET /api/admin/media-jobs/:jobId` 与 `POST /api/admin/media-jobs/:jobId/retry` 的响应字段、重试权限和幂等语义。

以上字段冻结前，后端不得新增这些路由，也不得由 Dashboard 通过旧 `/api/storage/upload-image` 兼容调用课程媒体接口。

- `POST /api/admin/media-assets`
- `GET /api/admin/media-assets`
- `GET/PATCH/DELETE /api/admin/media-assets/:assetId`
- `GET /api/admin/media-jobs/:jobId`
- `POST /api/admin/media-jobs/:jobId/retry`
- `POST /api/me/attachments`

视频上传立即返回资产 ID 和 `processing`，HTTP 请求不等待转码。私有附件只返回资源 ID，不返回永久 R2 URL。完整处理和播放契约见 [MEDIA.md](./MEDIA.md)。

## 审计、告警与导出

当前阶段 6 运维首个纵向切片状态：`VERIFIED`。留言 CRUD 的字段 Schema 尚未冻结，继续保持 `PLANNED`；审计查询、系统告警读取/解决和审计 CSV 导出已实现。

### 审计查询

`GET /api/admin/audit-logs` 需要 `audit.read`，只允许 `admin` 角色访问，使用通用分页。支持以下白名单筛选：`action`、`resourceType`、`resourceId`、`actorId`、`from`、`to`；时间为 ISO 8601 UTC，`from` 包含、`to` 不包含。结果按 `createdAt DESC, id DESC` 稳定排序，元素返回 `id, actorId, action, resourceType, resourceId, beforeJson, afterJson, ip, userAgent, createdAt`。审计没有修改和删除 API。

### 系统告警

- `GET /api/admin/alerts`：需要 `alerts.read`，使用通用分页；筛选为 `status=open|resolved`、`severity=info|warning|critical`、`type=backup_failure|worker_heartbeat|media_failure|capacity_threshold`，并支持 `from/to` 检测时间筛选。
- `POST /api/admin/alerts/:alertId/resolve`：需要 `alerts.write` 和同源 Origin；将 `open` 告警写为 `resolved` 并记录 `resolvedBy/resolvedAt`。重复解决已是 `resolved` 的告警返回当前状态，不重复写副作用；不存在返回 `404 NOT_FOUND`，非法状态返回 `409 ALERT_STATE_CONFLICT`。

告警响应包含 `id, type, severity, status, message, detectedAt, resolvedBy, resolvedAt`。告警由系统 service、备份、Worker 或容量检查创建，Dashboard 没有创建告警 API。

### 当前筛选 CSV

`GET /api/admin/exports/audit-logs.csv` 需要 `exports.read`。筛选字段与审计查询一致，可选 `limit`，范围为 `1..10000`，默认 `10000`。响应不使用 JSON envelope，返回 `text/csv; charset=utf-8` 和附件文件名 `audit-logs.csv`；固定列为 `id,actorId,action,resourceType,resourceId,beforeJson,afterJson,ip,userAgent,createdAt`。CSV 单元格统一转义并防止公式注入；导出不包含密码、Session、R2 Secret、私有签名地址或敏感配置。每次导出自身写入 `audit.export` 审计。

以上接口错误码包括 `AUDIT_INVALID`、`ALERT_INVALID`、`ALERT_STATE_CONFLICT` 和 `EXPORT_INVALID`。

容量阈值策略已在后端 service 实现：总预算 100 GB，80% 生成告警，90% 禁止新视频上传但允许数据库备份。容量采集和容量读数 API 尚未冻结，保持 `PLANNED`；在字段、数据来源和权限冻结前，不新增 `/api/admin/storage/capacity` 或其他兼容路径。

`GET/PATCH/DELETE /api/admin/inquiries` 仍为 `PLANNED`，待商务留言字段和状态契约冻结后实现。
