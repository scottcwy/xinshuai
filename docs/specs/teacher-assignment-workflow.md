# 教师课程作业闭环冻结规格

> 状态：`FROZEN`  
> 冻结日期：2026-07-28  
> 范围：教师在管理后台创建、维护、发布和批改课程作业。  
> 边界：本规格不授权修改学员页面、`/api/me/**`、登录跳转、学习播放或学员提交 UI。

本文件是冻结的目标契约，不是当前完成度快照。当前代码已提供小节作业 M:N 绑定 API，但管理端课程详情仍处于 `lesson.assignmentId` 到 `assignmentIds[]` 的迁移过渡期；实际阻塞与验收状态以 [Dashboard 后端阻塞清单](../dashboard/BACKEND-BLOCKERS.md) 和 [后端 API 规格](../backend/API.md) 为准。

## 1. 目标与成功标准

教师必须能够在自己负责的课程内完成以下闭环：

```text
查看课程作业 -> 创建草稿 -> 编辑 JSON 正文 -> 上传图片/视频附件
-> 关联并排序到多个小节 -> 发布 -> 查看提交 -> 富文本批改
-> 修改作业并再次发布
```

完成标准：教师不依赖全局作业列表；所有读写执行课程对象级权限；作业、版本、附件、提交和批改历史在修改后仍可追溯；未授权课程不可枚举或操作。

## 2. 术语与关系

- **Assignment**：课程内稳定的作业身份，负责归属、提交规则和当前/已发布版本指针。
- **Assignment Version**：不可变的题目快照，包含名称、Tiptap JSON 正文和该版本附件。
- **Lesson Assignment**：小节与作业的有序关联。
- **Submission**：学员针对具体 Assignment Version 的一次不可变提交。
- **Submission Review**：针对具体 Submission 的一次不可变批改。

冻结关系：

```text
Course 1:N Assignment
Lesson M:N Assignment
Assignment 1:N Assignment Version
Assignment Version 1:N Submission
Submission 1:N Submission Review
```

约束：Assignment 与 Lesson 必须属于同一 Course；禁止跨课程绑定。同一 Assignment 绑定多个 Lesson 时共享一套提交历史。若要求每个 Lesson 分别提交，教师必须复制为不同 Assignment。

## 3. 数据模型

### 3.1 Assignment

```text
assignment
- id
- course_id NOT NULL
- current_version_id NULL
- published_version_id NULL
- available_from NULL
- due_at NULL
- max_attempts NULL
- created_by NOT NULL
- created_at / updated_at / deleted_at
```

- `current_version_id` 是教师最新保存版本。
- `published_version_id` 是学员当前可见版本。
- `max_attempts = NULL` 表示不限次数。
- 名称和正文属于 Version，不在 Assignment 上维护第二份真源。

### 3.2 Version 与附件

```text
assignment_version
- id
- assignment_id NOT NULL
- version_no NOT NULL
- name NOT NULL
- content_doc JSONB NOT NULL
- document_schema_version NOT NULL
- change_note NULL
- created_by NOT NULL
- created_at NOT NULL

UNIQUE (assignment_id, version_no)
```

```text
assignment_version_attachment
- id
- assignment_version_id NOT NULL
- asset_id NOT NULL
- type CHECK (type IN ('image', 'video'))
- title NOT NULL
- sort_order NOT NULL
- created_at NOT NULL

UNIQUE (assignment_version_id, asset_id)
INDEX (assignment_version_id, sort_order)
INDEX (asset_id)
```

正文只保存 Tiptap JSON，不保存 HTML、Markdown 或正文内媒体节点。图片和视频全部作为有序附件，只保存 `asset_id`，禁止永久 URL、HLS URL、外链媒体、iframe 和 Base64。

### 3.3 Lesson 关联

```text
lesson_assignment
- lesson_id NOT NULL
- assignment_id NOT NULL
- sort_order NOT NULL
- created_by NOT NULL
- created_at NOT NULL

PRIMARY KEY (lesson_id, assignment_id)
INDEX (lesson_id, sort_order)
INDEX (assignment_id)
```

目标模型移除 `lesson.assignment_id` 和 `uq_lesson_assignment_active`。迁移必须先建表、回填、核对，再移除旧字段；不得跳过兼容阶段。

### 3.4 Submission 与 Review 扩展

```text
submission
- 保留 assignment_id
- 增加 assignment_version_id
- 增加 is_late
```

`assignment_id` 表示稳定作业身份，`assignment_version_id` 表示该答案实际对应的题目版本，两者语义不同，不是重复真源。

```text
submission_review
- grade INTEGER 0..100
- feedback_doc JSONB NOT NULL
- invalidated_at NULL
- invalidated_by NULL
- invalidation_reason NULL
```

正常读写不再以纯文本 `feedback` 为真源。旧纯文本只允许一次性迁移为 paragraph JSON。

## 4. 内容与媒体

- Assignment 正文和 Review 反馈均使用受限 Tiptap JSON。
- Assignment 正文支持段落、标题、加粗、斜体、删除线、列表、引用、代码和 HTTPS 链接。
- Review 反馈支持段落、标题、加粗、斜体、列表、引用、代码和 HTTPS 链接，不支持媒体附件。
- 服务端必须验证 node/mark 白名单、链接协议、文档大小、嵌套深度和非空内容。
- Assignment 图片支持预览和下载；视频支持在线播放；两者都必须通过 scoped token，不返回永久存储地址。
- Assignment 发布时所有附件必须为 `ready`。历史版本引用的媒体不得删除。

## 5. 保存、发布与版本

```text
创建 -> Version 1 成为 current -> Assignment 仍为草稿
发布 -> published 指向 current
修改 -> 新建不可变 Version N，更新 current，published 保持不变
再次发布 -> published 切换到 current
```

- 保存不立即影响学员。
- 草稿可以没有 Lesson 关联；发布时至少关联一个有效 Lesson。
- 恢复旧版本必须复制为新版本，不允许倒退版本指针或覆盖历史。
- 修改名称、正文或附件生成新 Version；修改 Lesson 关联、排序、截止时间和次数限制不生成 Version。
- 两位教师并发编辑时使用 expected version/pointer 做 optimistic concurrency，冲突返回 `409`，禁止静默覆盖。
- V1 不做定时发布、审批流、可视化 Diff 或独立撤回发布；下架通过解除 Lesson 关联完成。

## 6. 提交规则

- `available_from`、`due_at` 可空；为空分别表示发布后立即开放、无截止时间。
- 截止后允许提交，并在创建 Submission 时固定记录 `is_late = true`。
- `max_attempts` 可空；只有服务端成功创建 Submission 才消耗次数。
- Submission 不可编辑、撤回或删除，每次成功提交创建递增 `attempt_no`。
- 学员提交必须携带其加载的 `assignment_version_id`；若已发布版本变化，返回 `409 ASSIGNMENT_VERSION_CHANGED`。学员客户端必须保留答案，但实现属于学员 Agent。
- 满分固定 100，V1 仅人工批改；不做个人延期、班级差异规则、及格分或最终课程总成绩。

## 7. 批改与队列

- Review 的 `grade` 为必填 `0..100` 整数，`feedback_doc` 为必填非空 Tiptap JSON。
- Review 只追加，不更新或硬删除。重新批改创建新 Review，最新有效 Review 是当前结果。
- 撤回使用 `invalidated_at/by/reason`；原因必填。原批改教师或管理员可撤回，解除课程绑定的教师不可继续操作。
- 撤回当前 Review 后，上一个有效 Review 恢复为当前结果。
- 管理端显示并标记失效 Review；学员端不显示失效 Review。
- 每位学员最新 Submission 默认进入待批改队列。更早且未批改的 Submission 由查询推导为“已被新提交替代”，不新增状态表。
- 队列默认未批改优先，再按提交时间升序；支持待批改、已批改、迟交、已替代筛选。

## 8. 权限与管理接口

- Admin 可管理全部课程作业。
- Teacher 只能查看和维护 `course_teacher` 绑定课程的全部 Assignment。
- `created_by` 只用于审计，不决定所有权。
- 所有 Assignment、Version、Lesson 绑定、附件、Submission 和 Review 操作都必须反查 Course 并执行对象级权限。
- 教师流程不得依赖无课程范围的 `GET /api/admin/assignments`。

目标管理接口：

```text
GET/POST  /api/admin/courses/:courseId/assignments
GET/PATCH/DELETE /api/admin/assignments/:assignmentId
GET        /api/admin/assignments/:assignmentId/versions
POST       /api/admin/assignments/:assignmentId/publish
POST       /api/admin/assignments/:assignmentId/versions/:versionId/restore
PUT        /api/admin/lessons/:lessonId/assignments
GET        /api/admin/assignments/:assignmentId/submissions
GET/POST   /api/admin/submissions/:submissionId/reviews
POST       /api/admin/submission-reviews/:reviewId/invalidate
```

具体响应 envelope、错误码和请求字段在实现前必须同步到 `docs/backend/API.md`；不得让本规格与 API 权威文档长期分叉。

## 9. 教师端体验

- 课程详情提供课程作业列表、未关联筛选、创建、编辑、版本历史和发布状态。
- 小节提供“管理作业”，只能从本课程 Assignment 多选并排序。
- 从小节新建时仍创建课程级 Assignment，并默认关联当前 Lesson。
- 编辑器正文无媒体按钮；图片和视频在独立附件区上传、选择、排序、移除和查看处理状态。
- 视频 `processing` 时不可发布；上传失败允许重试且不破坏已保存正文。
- 批改页展示学员具体 Submission、附件、历史 Review，并使用 Tiptap 编辑反馈。

## 10. 迁移与并行开发边界

采用 expand-and-contract：先新增表和可空字段，回填并核对，再切换读写，最后在所有消费者迁移后删除旧字段。不得在学员 Agent 尚未适配时提前删除 `lesson.assignment_id`、Assignment 的旧内容字段或 Review 的旧反馈字段。

当前教师任务禁止修改：

```text
src/components/learner/**
src/routes/learn/**
src/routes/api/me/**
登录跳转和学习播放路径
```

需要学员 Agent 消费的新契约是：`lesson.assignments[]`、`assignmentVersionId`、`contentDoc`、Assignment 附件和 `feedbackDoc`。教师任务应输出清晰 handoff，不得通过修改学员文件越界完成闭环。

## 11. 明确非目标

- 全局作业模板库、跨课程共享、协同编辑。
- 正文内联图片/视频、外链媒体和通用 iframe。
- Rubric、自动评分、批量批改、批改草稿、逐段批注。
- 通知系统、评论区、个人延期、班级/分组规则、最终课程总成绩。
- 新的 workflow engine、event bus、grading queue 表、submission status 表或 assignment status history 表。

## 12. 验收标准

1. 教师可在自己负责的课程创建 JSON 作业、上传图片/视频附件、绑定多个 Lesson 并排序。
2. 一个 Lesson 可绑定多个 Assignment；同一 Assignment 可绑定多个 Lesson，且禁止跨课程绑定。
3. 保存产生新 current Version，发布才改变 published Version；旧 Submission 可还原对应题目和附件。
4. 发布拒绝空正文、无 Lesson、未就绪附件和无权限资源；并发覆盖返回稳定 `409`。
5. 教师只能读取和操作授权课程，Admin 可全局管理，未授权对象不可枚举。
6. 富文本 Review 可追加、重新批改和撤回；历史与当前结果语义符合本规格。
7. 待批改状态由事实查询推导，不增加多余状态机或队列表。
8. 数据迁移可核对、可回滚；旧消费者迁移前不删除兼容字段。
9. 教师任务对学员目录和 `/api/me/**` 保持零 diff。
10. 相关数据库、服务、权限、API、管理页面和契约测试通过，并同步权威文档。
