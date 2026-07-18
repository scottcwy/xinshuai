# 后端 API 规格

> 本文档是 Dashboard、`/learn` 和公开官网之间的唯一 API 契约。以下新业务接口默认为 `REQUIRED / PLANNED`；实现后必须逐项更新状态。

## 通用契约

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

- `GET /api/me/profile`
- `PATCH /api/me/profile`
- `POST /api/me/email-change`：向新邮箱发送验证，验证完成前不改变登录标识。
- `GET /api/admin/users`
- `GET /api/admin/users/:userId`
- `PATCH /api/admin/users/:userId/status`
- `POST /api/admin/users/:userId/email-reset`：只发起重置流程，不直接改邮箱。

禁用用户时立即撤销所有活动 Session，但不删除订单、资格、进度、提交或审计。

## 角色与权限

- `GET /api/admin/roles`
- `POST /api/admin/roles`：只创建自定义角色。
- `PATCH /api/admin/roles/:roleId`
- `DELETE /api/admin/roles/:roleId`：不得删除 `admin/teacher` 内置角色。
- `GET /api/admin/permissions`：权限码只读。
- `PUT /api/admin/roles/:roleId/permissions`
- `PUT /api/admin/users/:userId/roles`

修改角色权限、删除角色、移除 `admin` 角色是高风险操作。系统必须阻止删除最后一名有效管理员。权限码无 POST/PATCH/DELETE API。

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

## 站点内容管理

- `GET /api/admin/site-content/:key`
- `PUT /api/admin/site-content/:key/draft`
- `GET /api/admin/site-content/:key/preview`
- `POST /api/admin/site-content/:key/publish`
- `GET /api/admin/site-content/:key/versions`
- `POST /api/admin/site-content/:key/rollback`

`key` 只允许 `site-config` 和 `home-content`。更新草稿、发布和回滚都提交当前 `version`，冲突返回 `409 VERSION_CONFLICT`。发布和回滚写审计，回滚需要当前密码。

案例、团队、品牌和社交账号均使用 `/api/admin/{resource}` REST 接口。写入使用结构化 Schema，删除默认软删除，链接只允许 `https`。

## 课程、结构与教师

- `/api/admin/courses`：课程列表与创建。
- `/api/admin/courses/:courseId`：课程详情、修改和软删除。
- `POST /api/admin/courses/:courseId/publish`
- `/api/admin/courses/:courseId/chapters`
- `/api/admin/chapters/:chapterId/lessons`
- `/api/admin/assignments`
- `GET/PUT /api/admin/courses/:courseId/teachers`

课程字段包含 `title, category, excerpt, content_html, cover_asset_id, access_policy, access_days, is_published, sort_order`，`access_policy` 只允许 `free/restricted`。教师对所有课程子资源的访问都必须验证 `course_teacher`。

发布课程要求结构有效；关联视频必须为 `ready`；需要人工批改的课程必须为 `restricted` 并至少绑定一名教师。

## 学习与进度

- `GET /api/me/courses`
- `GET /api/me/courses/:courseId`
- `GET /api/me/lessons/:lessonId`
- `PUT /api/me/lessons/:lessonId/progress`
- `GET /api/me/courses/:courseId/progress`
- `POST /api/me/lessons/:lessonId/playback-token`

`free` 课程要求已验证邮箱；`restricted` 课程要求有效资格。播放 token 还必须校验课程、小节和媒体的归属关系。进度限制在 `0 <= position <= duration`，已完成状态不得被普通进度上报回退。

## 课程访问资格

- `GET /api/admin/courses/:courseId/access-grants`
- `POST /api/admin/courses/:courseId/access-grants`
- `POST /api/admin/access-grants/:grantId/revoke`
- `GET /api/me/course-access-grants`

人工资格请求包含 `userId, days, reason`。每次人工赠送、订单确认或延期补偿生成独立记录。撤销只标记对应记录，不删除进度。手工撤销需要原因、当前密码和审计。

## 作业、提交与批改

- `POST /api/me/assignments/:assignmentId/submissions`
- `GET /api/me/assignments/:assignmentId/submissions`
- `GET /api/admin/assignments/:assignmentId/submissions`
- `GET /api/admin/submissions/:submissionId/reviews`
- `POST /api/admin/submissions/:submissionId/reviews`

每次提交生成新 `submission`，不覆盖历史。每次批改生成新 `submission_review`，不覆盖原评分与反馈；当前结果取最新有效批改。免费课程 V1 不允许人工批改。

## 线下课程订单

- `GET /api/admin/course-orders`
- `POST /api/admin/course-orders`：只能创建 `pending`。
- `POST /api/admin/course-orders/:orderId/confirm`
- `POST /api/admin/course-orders/:orderId/cancel`
- `POST /api/admin/course-orders/:orderId/refund`

不使用现有通用 SaaS `/api/admin/orders`。一张课程订单只对应一个用户和一门课程。确认收款、整单退款需要当前密码，并在单个 PostgreSQL 事务中完成条件状态更新、资格变更和审计。重复请求不得产生第二条资格或退款记录。

## 媒体与附件

- `POST /api/admin/media-assets`
- `GET /api/admin/media-assets`
- `GET/PATCH/DELETE /api/admin/media-assets/:assetId`
- `GET /api/admin/media-jobs/:jobId`
- `POST /api/admin/media-jobs/:jobId/retry`
- `POST /api/me/attachments`

视频上传立即返回资产 ID 和 `processing`，HTTP 请求不等待转码。私有附件只返回资源 ID，不返回永久 R2 URL。完整处理和播放契约见 [MEDIA.md](./MEDIA.md)。

## 留言、审计、告警与导出

- `GET/PATCH/DELETE /api/admin/inquiries`
- `GET /api/admin/audit-logs`
- `GET /api/admin/alerts`
- `POST /api/admin/alerts/:alertId/resolve`
- `GET /api/admin/exports/:resource.csv`

审计无修改或删除 API。CSV 只导出当前白名单筛选结果，不提供全库一键导出，不包含密码、Session、私有地址或敏感配置。导出操作本身写审计。
