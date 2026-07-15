# 浮光AIGC后端规格

> 文档状态：`ACTIVE`。本文档是后端 API、数据、权限、状态机、媒体处理和安全要求的唯一权威规格。
>
> 官网页面、路由、文案、视觉和交互以 [`FRONTEND.md`](./FRONTEND.md) 为准。

## 文档使用规则

| 标记        | 含义                                                     | 使用方式                         |
| ----------- | -------------------------------------------------------- | -------------------------------- |
| `CONFIRMED` | 从现有管理后台请求、字段或可见行为中已确认               | 保持路径、方法、字段和响应兼容   |
| `REQUIRED`  | 官网、学院、支付或运营闭环必须补齐，但尚未被现有请求证明 | 作为新功能设计和验收依据         |
| `PROPOSED`  | 数据库、队列、事务、存储或部署的推荐方案                 | 实施前允许调整，调整后回写本文档 |

系统分为三个业务端：

- 官网：品牌展示、课程与案例公开读取、咨询获客。
- 学院：账号、课程授权、视频学习、进度、作业和批改。
- 管理后台：内容、课程、学员、订单、媒体、留言和权限管理。

## 研究范围

- 目标地址：[https://mg.staraigc.cn/dashboard](https://mg.staraigc.cn/dashboard)
- 研究方式：使用已登录的 Chrome 会话查看管理后台，并静态核对官网公开前端资源中的实际请求路径、HTTP 方法和表单字段。
- 研究日期：2026-07-13
- 当前登录角色：`admin`、`teacher`
- 只读保证：未点击保存、创建、提交、删除、确认收款、退款、取消、禁用、撤销授权等写操作；没有修改后台数据。

## 结论

管理后台目前包含 14 个业务模块：控制台、案例、课程、作业、作业批改、团队、合作品牌、社交媒体、订单、用户、学员、加密视频、视频库、留言。

前端已经明确调用一组接口，统一以 `/api` 为前缀。后端至少要实现下文的“已确认接口”，并补齐文末列出的学习端、支付回调、视频鉴权和审计能力，才能形成完整闭环。

## 一、通用接口约定

### 1. 鉴权

除登录接口外，管理后台请求均带：

```http
Authorization: Bearer <mgmt_token>
```

前端把 token 存在浏览器的 `mgmt_token` 中。后端必须在每个接口做服务端鉴权，不能只依赖前端隐藏菜单。

角色值固定为：

```text
admin     管理员
teacher   教师
student   学员
```

### 2. 响应 envelope

建议统一保持前端兼容格式：

```json
{
  "code": 0,
  "message": "ok",
  "data": {}
}
```

分页接口的 `data` 必须是：

```json
{
  "list": [],
  "total": 0
}
```

前端直接读取 `data.list` 和 `data.total`。详情接口读取 `data` 对象；图片上传读取 `data.url`；视频上传读取 `data.id`。

错误建议统一为：

```json
{
  "code": "VALIDATION_ERROR",
  "message": "标题不能为空",
  "data": null
}
```

建议使用 HTTP 状态码 `400/401/403/404/409/422/500`，同时保留 `code/message`，方便前端显示。

### 3. 分页和日期

- 默认 `page=1`、`pageSize=20`。
- `pageSize` 必须限制最大值；当前前端的下拉选择会请求 `200` 或 `500` 条，因此选项接口至少应支持这些值，或提供专用选项接口。
- 日期返回 ISO 8601，前端会按中国时区显示。
- 所有列表都必须稳定排序，建议使用 `sort_order/sort_index` 加 `id` 作为二级排序。

### 4. 权限矩阵

| 模块                       | admin |        teacher |      student |
| -------------------------- | ----: | -------------: | -----------: |
| 控制台                     |    读 |             读 |         禁止 |
| 课程、章节、小节           |  读写 |           读写 | 仅学习端接口 |
| 作业                       |  读写 |           读写 |   仅提交接口 |
| 作业批改                   |  读写 |           读写 | 禁止查看他人 |
| 学员进度                   |    读 |             读 |       仅本人 |
| 案例、团队、品牌、社交账号 |  读写 |           禁止 |         禁止 |
| 订单和课程授权             |  读写 | 默认禁止或只读 |   仅本人订单 |
| 用户、角色、状态、密码     |  读写 |           禁止 |         禁止 |
| 加密视频、视频库           |  读写 | 默认只读或禁止 | 禁止管理接口 |
| 留言                       |  读写 |           禁止 |         禁止 |

课程、作业、批改和学员页面对 `admin/teacher` 都可见。实际授权应以权限点控制，例如 `course:write`、`submission:review`，不要仅根据 URL 中是否含有 `admin` 判断。

## 二、已确认接口（`CONFIRMED`）

下列接口均来自当前后台前端实际使用的请求。路径中的 `/api` 是真实外部路径；代码内部有统一客户端时，模块可能只写 `/courses`，最终请求仍是 `/api/courses`。

## 1. 登录和控制台

### `POST /api/auth/login`

登录后台。

请求体：

```json
{
  "username": "chen",
  "password": "******"
}
```

成功响应：

```json
{
  "code": 0,
  "data": {
    "token": "<mgmt_token>"
  }
}
```

实现要求：校验用户存在、密码哈希、`is_active=1`、角色包含 `admin` 或 `teacher`；登录失败不要泄露“用户不存在”或“密码错误”的区别；记录登录时间、IP、User-Agent 和失败次数。

### `GET /api/auth/me`

返回当前后台用户。

建议响应：

```json
{
  "code": 0,
  "data": {
    "id": 1,
    "username": "chen",
    "name": "Chen",
    "email": "",
    "phone": "",
    "roles": ["admin", "teacher"],
    "is_active": 1
  }
}
```

### `GET /api/admin/stats`

控制台统计卡片和未读留言角标。

前端明确读取：

```json
{
  "code": 0,
  "data": {
    "totalUsers": 25,
    "totalCourses": 4,
    "totalStudents": 19,
    "totalPortfolio": 5,
    "unreadMessages": 0
  }
}
```

统计口径必须固定：`totalUsers` 是用户总数还是活跃用户数要在后端文档中明确；当前页面文案显示为“活跃用户”，建议统计 `is_active=1`。

## 2. 案例管理

### `GET /api/portfolio`

查询案例列表。查询参数：`page`、`pageSize`。

列表项字段：

```json
{
  "id": 1,
  "title": "案例标题",
  "service_type": "AI 工作流",
  "client": "客户名称",
  "owner": "负责人",
  "completed_at": "2026-06-29",
  "tags": ["AIGC 培训", "自动化"],
  "cover_image": "https://...",
  "video_url": "https://.../playlist.m3u8",
  "overview": "列表页摘要",
  "sort_index": 0,
  "created_at": "2026-06-29T10:00:00Z",
  "updated_at": "2026-06-29T10:00:00Z"
}
```

### `GET /api/portfolio/:id`

返回单个案例详情，字段同列表并包含完整 `content`。`content` 是 HTML 富文本。

### `POST /api/portfolio`

新建案例。请求体：

```json
{
  "title": "案例标题",
  "service_type": "商业影像",
  "client": "客户名称",
  "owner": "负责人",
  "completed_at": "2026-06-29",
  "tags": ["品牌策划"],
  "cover_image": "https://...",
  "video_url": "https://.../playlist.m3u8",
  "overview": "项目简短介绍",
  "content": "<p>案例正文</p>"
}
```

必填：`title`、`service_type`。`service_type` 当前页面选项为 `AI 工作流`、`商业影像`、`AIGC 培训`，后端可允许扩展但应限制长度。

### `PUT /api/portfolio/:id`

完整更新，字段与 `POST` 相同。建议后端采用白名单字段，避免客户端修改 `created_at`、作者等系统字段。

### `DELETE /api/portfolio/:id`

删除案例。建议软删除，并检查案例关联的视频、图片是否还有其他引用。

### `PATCH /api/portfolio/:id/sort`

只更新列表排序：

```json
{
  "sort_index": 3
}
```

排序更新应校验非负整数，并按 `sort_index ASC, id ASC` 返回。

## 3. 图片上传

### `POST /api/upload/image`

`multipart/form-data`，字段名必须是 `file`。

成功响应：

```json
{
  "code": 0,
  "data": {
    "url": "https://cdn.example.com/asset/xxx.webp",
    "key": "asset/xxx.webp",
    "width": 1200,
    "height": 800
  }
}
```

前端用于案例、课程、团队、品牌、社交账号、普通视频封面及富文本图片。前端接受的图片类型：

- 案例/课程：JPEG、PNG、WEBP、GIF
- 团队：JPEG、PNG、WEBP
- Logo：JPEG、PNG、WEBP、SVG

后端必须重新校验 MIME、真实文件头、大小、图片尺寸、扩展名和内容安全，不能信任浏览器传来的 `Content-Type`。SVG 需要清除脚本和外链，富文本图片需要做域名白名单或转存。

## 4. 课程、章节、小节

### `GET /api/courses`

课程列表。查询参数：

```text
page, pageSize, include_unpublished, category, is_published
```

后台会传 `include_unpublished=1`，并按 `category`、`is_published` 筛选。

列表项字段：

```json
{
  "id": 4,
  "title": "AI影视导演课：从剧本到成片",
  "category": "进阶",
  "excerpt": "课程摘要",
  "cover_image": "https://...",
  "lessons": 8,
  "duration": "约 320 分钟",
  "sort_order": 1,
  "is_published": 1,
  "is_paid": 1,
  "price": 9999,
  "access_days": 365,
  "created_at": "2026-06-29T06:13:50Z",
  "updated_at": "2026-06-29T06:13:50Z"
}
```

### `GET /api/courses/:id`

返回课程详情和 `content` HTML。建议同时返回章节数量、已发布小节数量等只读汇总，但不要让汇总字段覆盖真实章节数据。

### `POST /api/courses`

请求体：

```json
{
  "title": "AI影视导演课：从剧本到成片",
  "category": "进阶",
  "excerpt": "课程摘要",
  "cover_image": "https://...",
  "lessons": 8,
  "duration": "约 320 分钟",
  "content": "<p>课程介绍</p>",
  "sort_order": 1,
  "is_published": 1,
  "is_paid": 1,
  "price": 9999,
  "access_days": 365
}
```

必填：`title`、`category`。如果 `is_paid=1`，必须校验 `price >= 0` 和 `access_days >= 1`；价格应使用整数分或 Decimal 存储，不能使用浮点数做金额计算。

### `PUT /api/courses/:id`

完整更新课程，字段同 `POST`。发布课程时应校验封面、章节和小节是否满足上线要求；是否允许空课程上架需要明确产品规则。

### `DELETE /api/courses/:id`

删除或下架课程。建议默认软删除/下架，拒绝直接删除已有订单、授权、学习进度或作业提交引用的课程。

### 章节接口

| 方法     | 路径                                         | 请求体/返回                                |
| -------- | -------------------------------------------- | ------------------------------------------ |
| `GET`    | `/api/courses/:courseId/chapters`            | 返回章节数组                               |
| `POST`   | `/api/courses/:courseId/chapters`            | `{ "title": "章节标题", "sort_order": 1 }` |
| `PUT`    | `/api/courses/:courseId/chapters/:chapterId` | 同上，完整更新                             |
| `DELETE` | `/api/courses/:courseId/chapters/:chapterId` | 删除章节；有小节/提交时应保护或级联规则化  |

章节返回字段：`id`、`course_id`、`title`、`sort_order`、`created_at`、`updated_at`。

### 小节接口

| 方法     | 路径                                                           | 请求体/返回                     |
| -------- | -------------------------------------------------------------- | ------------------------------- |
| `GET`    | `/api/courses/:courseId/chapters/:chapterId/lessons`           | 返回小节数组                    |
| `POST`   | `/api/courses/:courseId/chapters/:chapterId/lessons`           | 创建小节                        |
| `PUT`    | `/api/courses/:courseId/chapters/:chapterId/lessons/:lessonId` | 完整更新                        |
| `DELETE` | `/api/courses/:courseId/chapters/:chapterId/lessons/:lessonId` | 删除小节；已有进度/提交时应保护 |

小节请求体：

```json
{
  "title": "小节标题",
  "description": "选填描述",
  "video_url": "https://.../playlist.m3u8",
  "assignment_id": 12,
  "sort_order": 1
}
```

`video_url` 当前前端直接保存加密视频的 `m3u8_url`，而不是保存 `video_id`。后端必须校验该 URL 属于本系统的视频资产且视频状态为 `ready`；推荐数据库同时保存 `video_id`，API 层继续输出 `video_url` 兼容当前前端。`assignment_id` 可为空，非空时必须校验作业存在。

## 5. 课程学员授权

### `GET /api/admin/courses/:courseId/access`

返回该课程已授权学员：

```json
{
  "code": 0,
  "data": [
    {
      "user_id": 19,
      "name": "学员姓名",
      "username": "student01",
      "phone": "",
      "expires_at": "2027-06-29T00:00:00Z",
      "granted_at": "2026-06-29T00:00:00Z"
    }
  ]
}
```

### `POST /api/admin/courses/:courseId/access`

手动授权：

```json
{
  "user_id": 19,
  "days": 365
}
```

`days` 必须是正整数。重复授权建议采用 upsert：若原权限未过期，则在当前到期时间上顺延或按产品规则覆盖；该规则必须固定并记录操作日志。

### `DELETE /api/admin/courses/:courseId/access/:userId`

撤销课程权限。必须记录操作人、原因和原到期时间；不要删除学习进度，方便恢复授权后继续学习。

订单确认收款时自动调用授权；退款时自动撤销授权。这两个动作必须与订单状态更新放在同一个事务或可靠 outbox 流程中。

## 6. 作业管理

### `GET /api/assignments`

查询作业列表。支持 `page`、`pageSize`，作业下拉框会请求最多约 500 条。

列表项：`id`、`name`、`content`、`created_at`、`updated_at`。列表最好返回 `content_text` 摘要，而不是把完整 HTML 塞进表格。

### `GET /api/assignments/:id`

返回作业详情，包含完整 HTML `content`。

### `POST /api/assignments`

请求体：

```json
{
  "name": "作业名称",
  "content": "<p>作业要求</p>"
}
```

`name` 必填。`content` 支持富文本中的图片、普通视频、表格、链接、代码块；后端必须做 HTML 白名单清洗，并对图片/视频 URL 做资源归属校验。

### `PUT /api/assignments/:id`

完整更新 `name` 和 `content`。已有提交的作业不应被物理删除或无审计修改。

### `DELETE /api/assignments/:id`

删除作业。存在小节关联或学生提交时建议只做软删除，历史提交仍能显示原作业名称和内容快照。

### `GET /api/assignments/pending-summary`

作业批改页面顶部的按课程/作业待批改汇总。前端期望 `data` 是数组：

```json
[
  {
    "assignment_id": 12,
    "course_id": 4,
    "course_title": "AI影视导演课",
    "assignment_name": "第一课作业",
    "pending_count": 2
  }
]
```

统计条件应是 `reviewed_at IS NULL`，并和 `pending-count` 使用同一个查询服务。

### `GET /api/assignments/pending-count`

侧边栏角标。当前前端读取 `data.total`：

```json
{
  "code": 0,
  "data": { "total": 2 }
}
```

不要让侧边栏和批改页使用不同的状态口径。

## 7. 作业提交和批改

### `GET /api/assignments/:assignmentId/submissions`

返回指定作业的提交列表。前端读取的字段：

```json
{
  "id": 1001,
  "user_id": 19,
  "user_name": "学员姓名",
  "username": "student01",
  "content": "提交文字",
  "images": [{ "url": "https://...", "label": "文件名", "type": "image" }],
  "reviewed_at": null,
  "grade": null,
  "feedback": "",
  "updated_at": "2026-07-13T10:00:00Z",
  "created_at": "2026-07-13T10:00:00Z"
}
```

当前前端兼容 `images` 为 JSON 字符串或数组，但后端建议统一返回数组。附件类型可包含 `image`、`video`、`file`，前端对图片可预览。

### `PATCH /api/assignments/:assignmentId/submissions/:submissionId/review`

批改请求体：

```json
{
  "grade": 86,
  "feedback": "结构清晰，可以继续加强镜头设计。"
}
```

规则：`grade` 可为空，非空时必须为 `0-100` 的整数；`feedback` 可为空但应限制长度；成功后写入 `reviewed_by`、`reviewed_at`、`updated_at`，并返回更新后的提交记录。

建议增加版本号或 `If-Match` 检查，防止两个教师同时覆盖批改；批改必须写审计日志。

## 8. 团队管理

### `GET /api/team`、`GET /api/team/:id`

列表支持 `page/pageSize`；详情用于编辑。

### `POST /api/team`、`PUT /api/team/:id`

请求体：

```json
{
  "cover_image": "https://...",
  "name": "成员姓名",
  "position": "AI 导师",
  "overview": "列表简介",
  "honors": "荣誉称号",
  "bio": "详细介绍",
  "location_country": "中国",
  "location_city": "上海",
  "years_exp": 8,
  "specialty": "影视制作、AI应用",
  "work_experience": "<p>工作经历</p>",
  "portfolio": "[{\"id\":1,\"title\":\"作品\",\"url\":\"https://...\"}]",
  "sort_order": 0,
  "is_active": 1
}
```

当前前端把 `portfolio` 序列化为 JSON 字符串提交，后端返回也应保持兼容。数据库更推荐拆成 `team_member_portfolio` 关联表，API 层再序列化；关联视频必须是普通视频库中 `status=ready` 的视频。

`name` 必填；`years_exp` 为非负整数；`is_active` 只能为 `0/1`。

### `DELETE /api/team/:id`

删除团队成员。建议软删除，保留已发布页面的历史引用。

## 9. 合作品牌

### `GET /api/brands`

支持 `page/pageSize`，返回 `id/name/logo/sort_order/is_active/created_at/updated_at`。

### `POST /api/brands`、`PUT /api/brands/:id`

请求体：

```json
{
  "name": "品牌名称",
  "logo": "https://...",
  "sort_order": 0,
  "is_active": 1
}
```

`name` 必填；Logo 由 `/api/upload/image` 先上传，再提交 URL。

### `DELETE /api/brands/:id`

删除品牌，建议软删除或仅隐藏。

## 10. 社交媒体账号

### `GET /api/social-accounts`

支持 `page/pageSize`，返回 `id/name/logo/link/sort_order/is_active/created_at/updated_at`。

### `POST /api/social-accounts`、`PUT /api/social-accounts/:id`

请求体：

```json
{
  "name": "微信公众号",
  "logo": "https://...",
  "link": "https://example.com/account",
  "sort_order": 0,
  "is_active": 1
}
```

`name` 必填；`link` 若存在必须校验 URL 协议，建议只允许 `https`。

### `DELETE /api/social-accounts/:id`

删除账号，建议软删除。

## 11. 订单管理

### `GET /api/admin/orders`

查询参数：`page`、`pageSize`、`status`。

状态值：

```text
pending    待确认
paid       已完成
failed     失败
refunded   已退款
cancelled  已取消
```

列表项：

```json
{
  "id": 100,
  "user_id": 19,
  "user_name": "学员姓名",
  "username": "student01",
  "phone": "",
  "course_id": 4,
  "course_title": "AI影视导演课",
  "amount": 9999,
  "status": "pending",
  "created_at": "2026-07-13T10:00:00Z",
  "paid_at": null
}
```

### `PATCH /api/admin/orders/:id/confirm`

确认人工收款。请求体当前为空。只允许 `pending -> paid`，成功时同时授予课程权限。

### `PATCH /api/admin/orders/:id/cancel`

取消订单。只允许 `pending -> cancelled`，不能取消已支付订单。

### `PATCH /api/admin/orders/:id/refund`

退款。只允许 `paid -> refunded`，成功时撤销课程权限。若已对接支付平台，必须先确认退款结果再落库，或使用明确的退款处理中状态。

订单模块必须重点实现：

1. 状态机校验，禁止任意状态覆盖。
2. `confirm/cancel/refund` 幂等，同一个订单重复请求不能重复授权、重复退款或重复写流水。
3. 订单、支付流水、课程授权使用事务或 outbox 保证最终一致。
4. 金额使用整数分或 Decimal；不能用 JavaScript/数据库浮点数直接结算。
5. 保存操作人、操作时间、支付渠道、外部交易号、退款号和操作日志。

## 12. 用户管理

### `GET /api/admin/users`

查询参数：`page`、`pageSize`、`role`。

列表项：`id`、`username`、`name`、`email`、`phone`、`roles` 数组、`is_active`、`created_at`。

### `POST /api/admin/users`

请求体：

```json
{
  "username": "teacher01",
  "name": "教师姓名",
  "password": "至少6位",
  "email": "teacher@example.com",
  "roles": ["teacher"]
}
```

前端要求密码至少 6 位、至少一个角色；后端应采用更强策略并做用户名/邮箱唯一约束。密码必须使用 Argon2id、bcrypt 或同等级安全哈希，禁止明文、可逆加密和日志记录原密码。

### `PATCH /api/admin/users/:id/roles`

请求体：

```json
{ "roles": ["teacher"] }
```

必须校验角色白名单和至少一个角色；管理员不能把系统最后一个 admin 移除，不能绕过审计修改角色。

### `PATCH /api/admin/users/:id/status`

请求体：

```json
{ "is_active": 0 }
```

状态只能为 `0/1`。禁止禁用当前操作人或最后一个可用管理员，除非有明确的强制接管流程；禁用后应立即使该用户的管理 token/session 失效。

### `PATCH /api/admin/users/:id/password`

请求体：

```json
{ "password": "新的安全密码" }
```

重新哈希并使旧会话失效。响应不得返回密码或哈希值。

## 13. 学员学习进度

### `GET /api/admin/students/progress`

查询参数：`page`、`pageSize`、`search`。`search` 搜索姓名或用户名。

列表项必须包含：

```json
{
  "id": 19,
  "name": "学员姓名",
  "username": "student01",
  "email": "student@example.com",
  "phone": "",
  "started_courses": 2,
  "completed_chapters": 8,
  "total_submissions": 5,
  "reviewed_submissions": 4,
  "avg_grade": 86.5,
  "last_activity": "2026-07-13T10:00:00Z"
}
```

平均分没有成绩时必须返回 `null`，不能用 `0` 混淆“没有提交”和“得 0 分”。

### `GET /api/admin/students/:id/progress`

前端直接读取 `data.user`、`data.courses`、`data.submissions`。建议完整响应：

```json
{
  "code": 0,
  "data": {
    "user": {
      "id": 19,
      "name": "学员姓名",
      "username": "student01",
      "email": "student@example.com",
      "phone": ""
    },
    "courses": [
      {
        "course_id": 4,
        "course_title": "AI影视导演课",
        "is_paid": 1,
        "total_chapters": 8,
        "completed_chapters": 3,
        "chapters": [
          {
            "id": 10,
            "title": "第一章",
            "completed_at": "2026-07-12T10:00:00Z",
            "lessons": [
              {
                "lesson_id": 100,
                "title": "第一节",
                "completed": true,
                "video_position": 120,
                "video_duration": 360
              }
            ]
          }
        ]
      }
    ],
    "submissions": [
      {
        "id": 1001,
        "course_title": "AI影视导演课",
        "chapter_title": "第一章",
        "grade": 86,
        "reviewed_at": "2026-07-13T10:00:00Z",
        "created_at": "2026-07-12T10:00:00Z"
      }
    ]
  }
}
```

完成章节的计算口径应统一：建议章节下所有必修小节完成后才算完成；播放位置应以秒为单位，限制在 `0 <= position <= duration`。

## 14. 加密视频管理

### 技术方案：自建 FFmpeg Worker + HLS

本项目不使用第三方点播转码服务，第一版采用单机自建视频点播链路：

```text
TanStack API
  -> 接收上传、保存 video_assets 和 media_jobs
  -> 返回 processing 状态

FFmpeg Worker
  -> 定时扫描 media_jobs
  -> 调用 FFmpeg 转码
  -> 生成 HLS playlist.m3u8 和分片
  -> 写回 ready/failed 状态

Caddy/Nginx
  -> 通过 HTTPS 提供 HLS 播放文件
```

第一版不引入 Redis/BullMQ，Worker 每隔几秒查询待处理任务即可；Worker 必须是独立进程，不能在 API 请求中同步执行 FFmpeg。视频目录建议为：

```text
/data/videos/source/{videoId}/original.mp4
/data/videos/hls/{videoId}/index.m3u8
/data/videos/hls/{videoId}/segment-000.ts
```

源文件保持私有。学员播放前通过播放接口校验登录态、课程授权和有效期，再返回短时签名地址或播放 token。视频量、并发或任务数量增长后，再迁移到对象存储并增加 Redis/队列。

### `GET /api/videos`

支持 `page`、`pageSize`。列表项：`id`、`title`、`status`、`m3u8_url`、`error_msg`、`created_at`、`updated_at`。

状态：`processing`、`ready`、`failed`。

### `GET /api/videos/:id`

返回单个视频的最新转码状态，前端每 3 秒轮询该接口，直到状态不再是 `processing`。

### `POST /api/videos`

`multipart/form-data`：

```text
title: 视频标题
file: MP4/MOV/WEBM 文件
```

上传成功应立即返回资产 ID，状态为 `processing`：

```json
{
  "code": 0,
  "data": {
    "id": 501,
    "title": "视频标题",
    "status": "processing"
  }
}
```

后端流程：保存原文件到私有数据盘、创建 `media_jobs` 任务、由 FFmpeg Worker 异步转码 HLS、生成 `playlist.m3u8` 和分片、写入 `m3u8_url`；失败写入 `error_msg` 并将状态设为 `failed`。HTTP 上传请求不能同步等待转码完成。

### `PATCH /api/videos/:id`

请求体：

```json
{ "title": "新标题" }
```

当前前端只编辑标题。禁止通过此接口覆盖转码结果或状态。

### `DELETE /api/videos/:id`

删除视频资产。必须检查课程小节、案例、团队作品集是否引用；建议先标记删除，异步清理对象存储。

视频上传和播放必须实现：真实 MIME/扩展名校验、大小限制、病毒扫描、私有数据盘、转码任务重试、失败原因脱敏、任务超时、孤儿文件清理、数据盘备份。`m3u8_url` 不应永久公开，学习端应使用短时签名 URL 或鉴权播放接口。

## 15. 视频库普通视频

### `GET /api/plain-videos`、`GET /api/plain-videos/:id`

字段：`id`、`title`、`status`、`url`、`cover_image`、`error_msg`、`created_at`、`updated_at`。

状态同样为 `processing`、`ready`、`failed`。前端每 3 秒轮询详情。

### `POST /api/plain-videos`

`multipart/form-data`：`title`、`file`。接受 MP4、MOV、WEBM。上传成功返回 `{ data: { id, status: "processing" } }`，后台异步压缩/转码并生成 `url`。

### `PATCH /api/plain-videos/:id`

请求体：

```json
{
  "title": "视频标题",
  "cover_image": "https://.../cover.webp"
}
```

### `DELETE /api/plain-videos/:id`

删除普通视频。若被团队作品集引用，应阻止删除、自动解除引用或进入回收站，三者必须确定一种规则。

## 16. 留言管理

### `GET /api/admin/messages`

查询参数：`page`、`pageSize`、`is_read`。`is_read` 支持 `0`、`1`，不传表示全部。

列表项：

```json
{
  "id": 1,
  "is_read": 0,
  "name": "联系人",
  "phone": "13800000000",
  "email": "hello@example.com",
  "company": "公司",
  "service": "AIGC 培训",
  "budget": "10-50万",
  "message": "留言正文",
  "created_at": "2026-07-13T10:00:00Z"
}
```

### `PATCH /api/admin/messages/:id/read`

标记已读。建议幂等；重复调用返回当前记录，不重复计数。

### `DELETE /api/admin/messages/:id`

删除留言。建议软删除并保留审计记录；详情弹窗打开时，当前前端会自动调用标记已读接口。

## 三、为完整业务闭环必须补齐的接口（`REQUIRED`）

这些接口不在当前管理后台 bundle 的直接调用清单中，不能称为“已确认现有接口”；但官网内容、学员学习、作业和在线支付闭环需要将它们纳入同一套 API 设计。

### 1. 官网公共内容和咨询

```text
GET  /api/public/site-config
GET  /api/public/home-content
GET  /api/public/courses
GET  /api/public/courses/:courseId
GET  /api/public/portfolio
GET  /api/public/portfolio/:id
GET  /api/public/team
GET  /api/public/brands
GET  /api/public/social-accounts
POST /api/contact/inquiries
```

- 公共读取接口只返回已发布、未删除内容，不返回管理备注、支付流水或学员私有数据。
- 课程详情可展示公开目录摘要，受限视频、完整内容和作业答案必须登录并检查课程权限。
- 咨询接口需要服务端校验、限流和去重，成功响应不暴露内部数据库结构。

### 2. 学员课程和权限

```text
GET  /api/me/courses
GET  /api/courses/:courseId/learning
GET  /api/courses/:courseId/chapters
GET  /api/lessons/:lessonId
GET  /api/me/course-access
```

返回当前用户可访问课程、章节、小节、作业关联、授权到期时间。服务端每次读取课程内容都要检查 `is_published`、用户角色和课程权限，不要只在前端拦截。

### 3. 播放授权和学习进度

```text
POST /api/lessons/:lessonId/playback-token
PUT  /api/me/lessons/:lessonId/progress
GET  /api/me/courses/:courseId/progress
```

建议请求体：

```json
{
  "position": 120,
  "duration": 360,
  "completed": false
}
```

播放 token 只允许当前有权用户访问，短时有效并绑定用户/课程/视频；进度写入应节流、幂等，完成状态不能被任意回退，后台统计从同一张进度表读取。

### 4. 学员提交作业和附件

```text
POST /api/assignments/:assignmentId/submissions
GET  /api/me/assignments/:assignmentId/submissions
POST /api/upload/attachment
```

提交应支持文字 `content` 和附件列表，附件上传先做类型、大小、病毒扫描和私有存储，再将资源 ID 写入提交记录。提交接口必须校验用户拥有对应课程权限、作业属于课程小节且作业未被删除。

### 5. 订单创建和支付回调

```text
POST /api/orders
GET  /api/orders
GET  /api/orders/:id
POST /api/payment/webhooks/:provider
```

订单创建需要服务端从课程 ID 读取价格，不能信任客户端传入金额；支付回调必须验签、幂等、记录原始通知，并通过订单状态机触发课程授权。管理端的人工确认只是补充路径，不应替代支付回调。

### 6. 审计和媒体运维

```text
GET  /api/admin/audit-logs
GET  /api/admin/media-jobs/:id
POST /api/admin/media-jobs/:id/retry
```

审计日志至少覆盖登录、角色变更、禁用用户、课程发布、手动授权、确认收款、退款、删除内容、批改作业和视频处理失败。重试接口需要权限、次数上限和幂等键。

## 四、推荐数据库实体和关系（`PROPOSED`）

```text
users ──< user_roles >── roles
users ──< course_access >── courses
courses ──< chapters ──< lessons
lessons ── assignment_id ──> assignments
users ──< submissions >── assignments
users ──< lesson_progress >── lessons
users ──< video_progress >── video_assets
users ──< orders >── courses
video_assets ──< media_jobs
plain_videos ──< team_member_portfolio >── team_members
```

建议的核心表：

| 表                      | 关键字段                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `users`                 | `id, username, name, email, phone, password_hash, is_active, created_at`                                           |
| `user_roles`            | `user_id, role, unique(user_id, role)`                                                                             |
| `courses`               | `title, category, excerpt, content_html, cover_image, price_cents, is_paid, access_days, is_published, sort_order` |
| `chapters`              | `course_id, title, sort_order`                                                                                     |
| `lessons`               | `chapter_id, title, description, video_id, video_url_legacy, assignment_id, sort_order`                            |
| `assignments`           | `name, content_html, content_text, deleted_at`                                                                     |
| `submissions`           | `assignment_id, user_id, content_html, attachments_json, grade, feedback, reviewed_by, reviewed_at, version`       |
| `course_access`         | `course_id, user_id, granted_at, expires_at, source, order_id, revoked_at`                                         |
| `orders`                | `user_id, course_id, amount_cents, status, provider, external_trade_no, paid_at, refunded_at`                      |
| `video_assets`          | `title, source_key, m3u8_key, status, error_msg, duration, created_at`                                             |
| `plain_videos`          | `title, source_key, url, cover_image, status, error_msg`                                                           |
| `portfolio_cases`       | 案例字段、`sort_index`、`deleted_at`                                                                               |
| `team_members`          | 团队字段、`work_experience_html`、`sort_order`、`is_active`                                                        |
| `team_member_portfolio` | `team_member_id, plain_video_id, sort_order`                                                                       |
| `brands`                | `name, logo, sort_order, is_active`                                                                                |
| `social_accounts`       | `name, logo, link, sort_order, is_active`                                                                          |
| `messages`              | 联系人字段、`is_read`、`read_at`、`deleted_at`                                                                     |
| `lesson_progress`       | `user_id, lesson_id, completed, completed_at, last_activity_at`                                                    |
| `video_progress`        | `user_id, lesson_id, position_seconds, duration_seconds, updated_at`                                               |
| `media_jobs`            | `asset_id, kind, status, attempts, error_msg, started_at, finished_at`                                             |
| `audit_logs`            | `actor_id, action, resource_type, resource_id, before_json, after_json, ip, created_at`                            |

必须建立的索引：

- 所有外键和软删除字段。
- `users.username` 唯一、`users.email` 按产品规则唯一。
- `courses(is_published, sort_order)`。
- `chapters(course_id, sort_order)`、`lessons(chapter_id, sort_order)`。
- `submissions(assignment_id, reviewed_at)`。
- `orders(status, created_at)`、`orders(external_trade_no)` 唯一。
- `course_access(user_id, course_id)` 唯一。
- `messages(is_read, created_at)`。
- `media_jobs(status, created_at)`。

## 五、关键状态机和事务

### 订单

```text
pending ──confirm──> paid ──refund──> refunded
pending ──cancel───> cancelled
pending ──payment failure──> failed
```

确认收款事务：锁定订单 -> 校验 `pending` -> 写支付/操作流水 -> 更新 `paid` -> upsert 课程授权 -> 提交事务。

退款事务：锁定订单 -> 校验 `paid` -> 调支付平台或登记退款 -> 更新 `refunded` -> 标记课程权限撤销 -> 提交事务。

### 视频

```text
processing ──transcode success──> ready
processing ──transcode failure──> failed
```

转码 worker 必须可重试，重复消费同一个任务不能生成多份不可追踪资产。

### 作业提交

```text
pending(reviewed_at = null) ──review──> reviewed(reviewed_at != null)
```

批改允许再次修改，但每次修改都应留审计记录；待批改统计只统计 `reviewed_at IS NULL`。

## 六、安全和质量要求

1. 富文本统一使用白名单清洗，禁止脚本、事件属性、危险协议和未授权 iframe；同时生成纯文本摘要。
2. 所有上传接口做真实 MIME、扩展名、大小、文件头、病毒扫描、随机对象名和私有存储；下载/播放使用短时签名地址。
3. 管理接口做 RBAC、对象级权限和审计；不能因为用户能打开前端路由就默认有写权限。
4. 列表参数做类型、范围、排序字段白名单校验，避免 SQL 注入和超大分页。
5. 删除课程、作业、视频、团队成员和普通视频前检查引用，使用软删除或回收站保护历史数据。
6. 订单、授权、退款、批改、角色变更使用幂等键或状态条件更新，重复请求返回同一业务结果。
7. 错误响应不能泄露密码哈希、对象存储密钥、转码命令、支付签名和内部堆栈。
8. 对登录、上传、批改、支付回调和管理写接口限流；支付回调按外部交易号去重。
9. 对 HTML、URL、JSON 字符串字段设置长度上限，避免把大正文或异常 JSON 直接写入数据库。
10. 为每个状态机和权限边界补充集成测试，尤其是“教师不能管理 admin-only 资源”“退款后不能播放”“重复确认不会重复授权”。

## 七、建议实现顺序

### 第一阶段：基础设施

认证、token/session、RBAC、统一响应、错误处理、分页、审计、对象存储和上传安全。

### 第二阶段：内容和课程

案例、图片上传、课程、章节、小节、作业、团队、品牌、社交账号、留言。

### 第三阶段：媒体

普通视频、加密视频、异步队列、HLS/压缩、状态轮询、失败重试、签名播放地址。

### 第四阶段：学习闭环

课程授权、学员课程读取、播放进度、作业提交、附件、批改和学员统计。

### 第五阶段：交易和运营

订单创建、支付回调、人工确认、取消、退款、权限联动、财务流水和审计报表。

## 最终交付判断

如果只为了让当前管理后台页面可用，优先实现“已确认接口”并严格保持 `data.list/data.total`、字段名和状态值兼容；如果要让官网、学院学习端、支付和视频真正上线，必须同时实现“建议补齐接口”、课程授权事务、学习进度表、签名播放和审计日志。当前 Chrome 研究过程保持只读，没有修改后台数据。

## 最小验收标准

1. 未登录、无角色和无权限请求分别返回正确的 `401/403`。
2. 所有列表稳定返回 `data.list/data.total`，分页、搜索、筛选和排序参数经过校验。
3. 重复确认订单、退款、授权、支付回调和批改不产生重复副作用。
4. 课程、作业、视频和内容删除不破坏历史订单、授权、进度和提交记录。
5. 视频处理失败能返回 `failed/error_msg`，可受控重试且不产生孤儿文件。
6. 富文本、上传、播放地址、密码、支付回调和管理写操作通过安全校验。
7. 角色变更、用户禁用、授权、订单、退款、批改和删除均有审计记录。

## 待确认产品与后端决策

1. 官网课程是否展示实际价格，个人课程是否允许直接支付。
2. 支付渠道、退款规则和人工确认收款的使用边界。
3. 学院与官网是否共用账号，是否需要邮箱验证或邀请码。
4. 课程到期后是禁止访问、允许复习，还是进入续费状态。
5. 教师是否可以手动授权课程，案例和学员评价是否需要发布审核流。
6. 官网、学院和管理后台的最终部署边界以及跨域、Cookie 和会话方案。
7. 企业线索是否需要 CRM 对接、负责人分配、跟进状态和回访提醒。
