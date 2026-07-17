# 后端 API 规格

## 通用约定

### 鉴权

- 官方前端使用 better-auth Cookie Session。
- 旧管理接口接受 `Authorization: Bearer <session_token>`。
- 未认证返回 HTTP `401`，已认证但无权限返回 `403`。
- 禁用用户、过期 Session 和被撤销角色必须立即失效。

### 响应

旧管理接口保持：

```json
{ "code": 0, "message": "ok", "data": {} }
```

旧管理分页接口保持：

```json
{ "code": 0, "message": "ok", "data": { "list": [], "total": 0 } }
```

错误同时使用正确 HTTP 状态码和稳定错误码：

```json
{ "code": "VALIDATION_ERROR", "message": "标题不能为空", "data": null }
```

现有 ShipAny 通用接口继续使用 `data.items/data.total`。不得全局修改响应工具；兼容由领域路由完成。

### 分页和日期

- 默认 `page=1`、`pageSize=20`。
- 普通列表 `pageSize <= 100`；选项接口可明确允许 `200` 或 `500`。
- 日期使用 ISO 8601 UTC，前端按中国时区显示。
- 列表必须稳定排序，业务排序字段后追加 `id` 作为次级排序。
- 搜索、筛选和排序字段全部使用白名单。

## 权限矩阵

| 模块                       | admin | teacher  | student        |
| -------------------------- | ----- | -------- | -------------- |
| 控制台                     | 读    | 读       | 禁止           |
| 课程、章节、小节           | 读写  | 读写     | 学习接口       |
| 作业、批改                 | 读写  | 读写     | 提交和查看本人 |
| 学员进度                   | 读    | 读       | 仅本人         |
| 案例、团队、品牌、社交账号 | 读写  | 禁止     | 禁止           |
| 线下订单、课程授权         | 读写  | 默认禁止 | 仅本人授权结果 |
| 用户、角色、状态、密码     | 读写  | 禁止     | 禁止           |
| 媒体管理                   | 读写  | 按权限点 | 禁止           |
| 留言、审计                 | 读写  | 禁止     | 禁止           |

## 认证和控制台

### `POST /api/auth/login` (`CONFIRMED`)

请求 `{ username, password }`。校验用户存在、密码、用户启用状态及 `admin`/`teacher` 角色；错误不得区分用户名不存在和密码错误。成功创建 better-auth Session 并返回 `{ token }`。记录登录时间、IP、User-Agent 和失败次数。

### `GET /api/auth/me` (`CONFIRMED`)

返回 `id, username, name, email, phone, roles, is_active`。

### `GET /api/admin/stats` (`CONFIRMED`)

返回 `totalUsers, totalCourses, totalStudents, totalPortfolio, unreadMessages`。`totalUsers` 固定统计启用用户。

## 案例和公共内容

### 管理接口 (`CONFIRMED`)

- `GET /api/portfolio`
- `GET /api/portfolio/:id`
- `POST /api/portfolio`
- `PUT /api/portfolio/:id`
- `DELETE /api/portfolio/:id`
- `PATCH /api/portfolio/:id/sort`

案例字段：`title, service_type, client, owner, completed_at, tags, cover_image, video_id, video_url, overview, content, sort_index`。`title`、`service_type` 必填；删除默认软删除；排序为非负整数。`video_url` 只作为旧接口兼容输出，数据库保存 `video_id`。

### 公共接口 (`REQUIRED`)

- `GET /api/public/site-config`
- `GET /api/public/home-content`
- `GET /api/public/courses`
- `GET /api/public/courses/:courseId`
- `GET /api/public/portfolio`
- `GET /api/public/portfolio/:id`
- `GET /api/public/team`
- `GET /api/public/brands`
- `GET /api/public/social-accounts`

公共接口只返回已发布、未删除内容。课程详情只返回公开目录摘要，不返回受限视频、完整学习内容、作业答案或内部价格字段。官网不提供课程支付入口。

### 首页内容管理 (`REQUIRED`)

- `GET /api/admin/site-content/:key?locale=zh`
- `PUT /api/admin/site-content/:key?locale=zh`
- `POST /api/admin/site-content/:key/publish?locale=zh`

`key` 只允许 `site-config` 和 `home-content`。读取接口返回 `draft, published, version, published_at, updated_at`；更新接口只写草稿，并要求提交当前 `version`；发布接口校验完整结构后更新公开版本。版本冲突返回 `409`，所有更新和发布操作写审计日志。

`site-config` 保存机构名称、联系方式、地址、默认 SEO 和全局 CTA 等稳定配置；`home-content` 保存首页各固定区块的文案、媒体资源 ID、排序和显隐状态。它们是有固定 Schema 的内容文档，不允许保存任意 HTML 页面或自定义组件代码。

## 图片和附件

### `POST /api/upload/image` (`CONFIRMED`)

保持旧管理后台的 `multipart/form-data` 字段 `file`，成功返回 `url, key, width, height`。官网案例封面、团队头像、品牌 Logo 和首页图片写入公开资源 Bucket；课程内容、作业和后台内部图片写入私有资源 Bucket。资源用途由服务端业务参数决定，客户端不能直接指定 Bucket。路由内部复用统一上传服务，不复制存储逻辑。

### `POST /api/upload/attachment` (`REQUIRED`)

只允许已认证用户上传作业附件。成功返回资源 ID、原文件名、类型、大小，不直接返回永久 R2 地址。具体限制见 [SECURITY.md](./SECURITY.md)。

## 课程、章节和小节

### 课程 (`CONFIRMED`)

- `GET /api/courses`
- `GET /api/courses/:id`
- `POST /api/courses`
- `PUT /api/courses/:id`
- `DELETE /api/courses/:id`

字段：`title, category, excerpt, content, cover_image, price_cents, is_paid, access_days, is_published, sort_order`。`price_cents` 仅供后台线下订单参考，不产生官网支付入口。存在订单、授权、进度或提交引用时不得硬删除。

### 章节 (`CONFIRMED`)

- `GET /api/courses/:courseId/chapters`
- `POST /api/courses/:courseId/chapters`
- `PUT /api/courses/:courseId/chapters/:chapterId`
- `DELETE /api/courses/:courseId/chapters/:chapterId`
- `PATCH /api/courses/:courseId/chapters/:chapterId/sort`

### 小节 (`CONFIRMED`)

- `GET /api/chapters/:chapterId/lessons`
- `POST /api/chapters/:chapterId/lessons`
- `PUT /api/chapters/:chapterId/lessons/:lessonId`
- `DELETE /api/chapters/:chapterId/lessons/:lessonId`
- `PATCH /api/chapters/:chapterId/lessons/:lessonId/sort`

小节可关联一个 `video_id` 和一个 `assignment_id`。视频必须属于本系统且状态为 `ready`；旧接口继续输出 `video_url`。

## 课程授权

- `GET /api/admin/courses/:courseId/access` (`CONFIRMED`)
- `POST /api/admin/courses/:courseId/access` (`CONFIRMED`)
- `DELETE /api/admin/courses/:courseId/access/:userId` (`CONFIRMED`)
- `GET /api/me/course-access` (`REQUIRED`)

手动授权请求包含 `user_id, days, reason`。`days` 为正整数。重复授权从现有未过期时间继续顺延；已过期授权从当前时间开始。撤销只写 `revoked_at`，不删除进度。所有授权和撤销记录操作人及原因。

## 作业、提交和批改

### 作业 (`CONFIRMED`)

- `GET /api/assignments`
- `GET /api/assignments/:id`
- `POST /api/assignments`
- `PUT /api/assignments/:id`
- `DELETE /api/assignments/:id`
- `GET /api/assignments/pending-summary`
- `GET /api/assignments/pending-count`

作业字段为 `name, content, content_text`。存在小节引用或提交时只允许软删除。

### 提交和批改

- `GET /api/assignments/:assignmentId/submissions` (`CONFIRMED`)
- `PATCH /api/assignments/:assignmentId/submissions/:submissionId/review` (`CONFIRMED`)
- `POST /api/assignments/:assignmentId/submissions` (`REQUIRED`)
- `GET /api/me/assignments/:assignmentId/submissions` (`REQUIRED`)

学员提交前必须拥有课程授权。批改的 `grade` 可为空或为 `0-100` 整数，`feedback` 有长度上限。更新使用 `version` 乐观锁，每次批改写审计记录。

## 团队、品牌和社交账号

### 团队 (`CONFIRMED`)

- `GET /api/team`、`GET /api/team/:id`
- `POST /api/team`、`PUT /api/team/:id`
- `DELETE /api/team/:id`

字段包含 `name, title, avatar, bio, work_experience, portfolio, sort_order, is_active`。作品集数据库使用关联表，旧接口兼容 JSON 输出。

### 品牌 (`CONFIRMED`)

- `GET /api/brands`
- `POST /api/brands`、`PUT /api/brands/:id`
- `DELETE /api/brands/:id`

字段为 `name, logo, sort_order, is_active`，删除采用隐藏或软删除。

### 社交账号 (`CONFIRMED`)

- `GET /api/social-accounts`
- `POST /api/social-accounts`、`PUT /api/social-accounts/:id`
- `DELETE /api/social-accounts/:id`

字段为 `name, logo, link, sort_order, is_active`，链接只允许 `https`。

## 线下订单

- `GET /api/admin/orders` (`CONFIRMED`)
- `PATCH /api/admin/orders/:id/confirm` (`CONFIRMED`)
- `PATCH /api/admin/orders/:id/cancel` (`CONFIRMED`)
- `PATCH /api/admin/orders/:id/refund` (`CONFIRMED`)

不存在官网 `POST /api/orders` 或课程支付 webhook。订单由后台创建或导入，金额使用整数分。确认订单必须在一个 PostgreSQL 事务中完成状态条件更新、操作流水和课程授权；退款登记线下退款结果并撤销授权。重复操作不得产生第二次授权或退款记录。

## 用户和学员

### 用户管理 (`CONFIRMED`)

- `GET /api/admin/users`
- `POST /api/admin/users`
- `PATCH /api/admin/users/:id/roles`
- `PATCH /api/admin/users/:id/status`
- `PATCH /api/admin/users/:id/password`

用户名和邮箱唯一。密码由 better-auth 安全哈希，不允许明文或可逆存储。不得移除系统最后一个有效 admin。禁用用户时撤销其活动 Session。

### 学员统计 (`CONFIRMED`)

- `GET /api/admin/students/progress`
- `GET /api/admin/students/:id/progress`

详情返回 `user, courses, submissions`。平均分没有成绩时返回 `null`；章节只有在所有必修小节完成后才算完成。

### 学习端 (`REQUIRED`)

- `GET /api/me/courses`
- `GET /api/courses/:courseId/learning`
- `GET /api/courses/:courseId/chapters`
- `GET /api/lessons/:lessonId`
- `POST /api/lessons/:lessonId/playback-token`
- `PUT /api/me/lessons/:lessonId/progress`
- `GET /api/me/courses/:courseId/progress`

每次读取课程、小节和播放地址都必须校验发布状态、用户角色、授权有效期和撤销状态。播放进度限制在 `0 <= position <= duration`，完成状态不得被普通进度上报回退。

## 媒体管理

- `GET /api/videos`、`GET /api/videos/:id` (`CONFIRMED`)
- `POST /api/videos` (`CONFIRMED`)
- `PATCH /api/videos/:id` (`CONFIRMED`)
- `DELETE /api/videos/:id` (`CONFIRMED`)
- `GET /api/plain-videos`、`GET /api/plain-videos/:id` (`CONFIRMED`)
- `POST /api/plain-videos` (`CONFIRMED`)
- `PATCH /api/plain-videos/:id` (`CONFIRMED`)
- `DELETE /api/plain-videos/:id` (`CONFIRMED`)
- `GET /api/admin/media-jobs/:id` (`REQUIRED`)
- `POST /api/admin/media-jobs/:id/retry` (`REQUIRED`)

媒体状态固定为 `processing, ready, failed`。上传立即返回资产 ID；HTTP 请求不等待转码。详情允许前端每 3 秒轮询。删除前检查课程、案例和团队作品集引用。完整链路见 [MEDIA.md](./MEDIA.md)。

## 留言和审计

- `POST /api/contact/inquiries` (`REQUIRED`)
- `GET /api/admin/messages` (`CONFIRMED`)
- `PATCH /api/admin/messages/:id/read` (`CONFIRMED`)
- `DELETE /api/admin/messages/:id` (`CONFIRMED`)
- `GET /api/admin/audit-logs` (`REQUIRED`)

咨询接口执行服务端校验、限流和短时间去重。标记已读为幂等操作。删除留言采用软删除。审计日志不允许通过普通管理接口修改或删除。
