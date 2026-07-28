# 教师作业闭环 → 学员侧 Handoff

状态：教师闭环已在分支 `codex/teacher-assignment-workflow` 完成（数据库、领域服务、管理 API、教师 UI、契约测试、文档）。本文件是 spec `teacher-assignment-workflow.md` §10 要求的交接文档，面向学员 Agent。所有条目均对照代码核实，不是愿景描述。

边界重申：教师任务未修改 `src/components/learner/**`、`src/routes/learn/**`、`src/routes/api/me/**` 中任何文件。学员冻结路由的行为变化全部来自共享 service 层，且保持响应形状兼容。

## 一、已生效、学员端无需改动的服务端行为

以下变化通过 `src/modules/submissions/service.ts`（学员路由的薄封装下层）已经生效：

1. **提交绑定作业版本**：`createSubmission` 将新提交写入 `assignmentVersionId = 当前 published_version_id`。作业无已发布版本时拒绝提交（`409 ASSIGNMENT_NOT_AVAILABLE`）。
2. **调度约束在服务端强制**：
   - `availableFrom` 未到 → `409 ASSIGNMENT_NOT_AVAILABLE`（"作业尚未开放提交"）；
   - `dueAt` 之后允许提交，但 `isLate` 不可变落库（迟交不拒绝、只标记）；
   - `maxAttempts` 用尽 → `409 SUBMISSION_ATTEMPT_LIMIT`；尝试次数只被成功创建消耗。
3. **学员批改历史过滤已撤回记录**：`listSubmissionReviewsForLearner` 只返回 `invalidated_at IS NULL` 的记录（spec §7"学员端不显示失效 Review"）。响应元素形状不变，`invalidatedAt` 字段保留且恒为 `null`；`total` 同步只计有效记录。
4. **纯文本反馈镜像**：教师用富文本（`feedbackDoc`）批改时，服务端序列化镜像到 `feedback` 列。现有学员 UI 读 `feedback` 纯文本不会看到空反馈。
5. **legacy 1:1 列镜像**：小节-作业已迁移为课程内 M:N（`lesson_assignment` 表）。管理端每次整体替换绑定时同步回写 `lesson.assignment_id`（取绑定列表第一个；若该作业已被其他小节的 legacy 列占用则置 `null`，因为旧列有唯一约束）。学员端现有 `assignment`/`assignmentId` 读取路径不破。
6. **正文镜像**：教师端正文真源是版本化 Tiptap JSON（`assignment_version.content_doc`），但 `assignment` 行继续镜像 `content_html`/`content_text`，学员端现有 `contentHtml`/`contentText` 读取不破。

## 二、学员 Agent 待消费的新契约（spec §10 清单）

以下能力后端已就绪，等待学员侧接入。涉及 `src/routes/api/me/**` 的接线属于学员 Agent 边界，教师任务未越界实施。

### 1. `lesson.assignments[]`（课程内 M:N）

- 现状：`GET /api/me/lessons/:lessonId` 仍通过 legacy `lesson.assignment_id` 返回单个 `assignment`。
- 影响：一个小节绑定多个作业时，学员目录只能看到第一个；legacy 列冲突时看不到任何作业。
- 待办：学员端点改为读 `lesson_assignment` 表（按 `sort_order` 升序），响应扩展为 `assignments[]`。管理端参考实现：`listLessonAssignmentIds`（`src/modules/assignments/service.ts`）。
- 数据保证：`lesson_assignment` 只包含同课程作业，绑定由 `PUT /api/admin/lessons/:lessonId/assignments` 整体替换维护。

### 2. `assignmentVersionId` 与提交乐观校验

- 现状：`createSubmission` 已支持可选 `expectedAssignmentVersionId` 入参（不匹配 → `409 ASSIGNMENT_VERSION_CHANGED`），但冻结的学员路由 `POST /api/me/assignments/:assignmentId/submissions` 只透传 `contentHtml` 和 `attachmentAssetIds`，未接线该字段。
- 待办：学员提交 UI 读取当前 `publishedVersionId` 并随提交携带，提交路由透传 `expectedAssignmentVersionId`；收到 `409 ASSIGNMENT_VERSION_CHANGED` 时提示刷新。
- 兼容性：不传该字段行为不变（服务端仍绑定当前已发布版本），接入是增强而非破坏。

### 3. `contentDoc`（作业正文富文本）

- 现状：学员端消费镜像的 `contentHtml`/`contentText`。版本化真源 `content_doc` 是受限 Tiptap JSON（节点白名单 `doc/paragraph/heading/text/bulletList/orderedList/listItem/blockquote/codeBlock/hardBreak`，标记 `bold/italic/strike/code/link`，link 仅 https）。
- 待办：学员端若要富文本渲染，需新增 me 契约暴露**已发布版本**的 `contentDoc`（注意：只能暴露 published 版本，草稿版本不得泄露给学员）。
- 渲染参考：管理端编辑器在 `src/components/assignment-doc-editor.tsx`（`sanitizeAssignmentDoc` 可复用做防御性清洗）。

### 4. Assignment 附件（版本附件）

- 现状：附件挂在 `assignment_version_attachment`（只存 `asset_id` + 可选 `title`，每版本 ≤20 个，发布时全部 `ready`）。学员端目前无任何读取通道。
- 待办：学员端点需要按当前已发布版本列出附件，并为 image/video 资产走既有的签名 URL/播放通道（不得返回永久 R2 URL）。管理端参考：`getAssignmentDetail` 返回的 `publishedVersion.attachments`（内部由 `getVersionAttachmentRows` 投影）。

### 5. `feedbackDoc`（批改富文本）

- 现状：`GET /api/me/submissions/:submissionId/reviews` 元素只投影纯文本 `feedback`（镜像），不含 `feedbackDoc`。
- 待办：学员端若要富文本反馈，扩展该投影加 `feedbackDoc`（白名单同正文但**不含 strike**）。契约测试 `assignment-workflow-routes-contract.test.mjs` 当前断言学员段不投影 `feedbackDoc`——接入时该断言随契约一起更新。
- 已保证：已撤回批改已在服务层过滤，学员端接入 `feedbackDoc` 时无需再处理失效记录。

## 三、学员流相关错误码增量

均已注册 `src/lib/resp.ts`，HTTP 状态统一 409：

| code                         | 触发                                               | 学员 UI 建议         |
| ---------------------------- | -------------------------------------------------- | -------------------- |
| `ASSIGNMENT_NOT_AVAILABLE`   | 作业无已发布版本，或 `availableFrom` 未到          | 提示"作业尚未开放"   |
| `ASSIGNMENT_VERSION_CHANGED` | `expectedAssignmentVersionId` 与当前已发布版本不符 | 提示刷新后重新提交   |
| `SUBMISSION_ATTEMPT_LIMIT`   | 超过 `maxAttempts`                                 | 提示已达最大提交次数 |

既有错误码（`COURSE_ACCESS_REQUIRED`、`SUBMISSION_ATTACHMENT_INVALID` 等）语义不变。

## 四、禁止事项（对学员 Agent 同样适用）

- 不得复活无课程范围的全局 `GET/POST /api/admin/assignments`（已移除）。
- 学员端任何契约不得暴露草稿版本、他人提交、教师邮箱或管理字段。
- 批改记录不硬删除；学员端不得展示已撤回批改。
- 版本行不可变：任何"修改作业"都是复制新版本，学员端不要缓存版本内容跨 `assignmentVersionId` 复用。

完整管理端契约见 `docs/backend/API.md`「作业、提交与批改」章节；产品语义以冻结 spec `docs/specs/teacher-assignment-workflow.md` 为准。
