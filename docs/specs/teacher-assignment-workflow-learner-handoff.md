# 教师作业闭环 -> 学员侧验收记录

状态：学员侧新契约已完成接入。本文件记录当前代码事实，验收基准仍为 `docs/specs/teacher-assignment-workflow.md`。

## 一、线上事实来源

- 课程发布会生成不可变 `course_version` 快照，记录课程结构、小节视频、教师和按顺序排列的作业版本绑定。
- 默认读取当前 `published_version_id` 指向的快照；课程草稿修改不会穿透线上。课程页、小节页和独立作业 URL 可以通过 `courseVersionId` 继续读取同一历史快照。
- 历史快照只决定内容；课程授权使用当前发布版本的 `accessPolicy`。快照引用图或同一作业的版本/调度事实不一致时 fail closed 为 `COURSE_SNAPSHOT_INVALID`。
- 下架停止公开和学员读取；再次发布生成新版本，不覆盖历史版本。
- 迁移 `0014_course_publish_runtime.sql` 为既有已发布课程生成规范化快照，避免升级后课程目录消失；`0015_repair_course_version_runtime.sql` 修复曾记录为已执行但未完整安装规范化字段的 PostgreSQL 数据库。

## 二、学员作业契约

### 1. 小节 M:N 作业

`GET /api/me/lessons/:lessonId` 返回按 `lesson_assignment.sort_order` 排序的 `assignments[]`。每项包含：

- `id`
- `versionId`
- `name`
- `contentDoc`
- `contentHtml` / `contentText` 兼容镜像
- 当前发布版本的 `attachments[]`

前端小节页为每个作业独立渲染 `AssignmentWorkspace`。目录使用 `assignmentIds[]` 判断作业数量；legacy `assignmentId` 只保留数据迁移兼容，不再作为正式学员读取来源。

课程作业列表先按资格和章节解锁状态过滤，再按 `assignmentId` 去重。同一作业绑定多个小节时，链接携带第一个可见绑定的 `lessonId`；独立 URL 未指定 `lessonId` 时使用相同选择规则。

### 2. 提交版本校验

`POST /api/me/assignments/:assignmentId/submissions` 的 `expectedAssignmentVersionId` 现在是必填字段，不再兼容缺省提交。课程页和小节页还会透传读取时的 `courseVersionId + lessonId`。服务端同时校验：

- 请求版本与课程发布快照绑定的版本一致；
- 课程版本仍是当前发布版本；历史快照只读，不能新建提交；
- 作业所属课程与发布快照的课程归属一致，快照异常时 fail closed；
- 作业仍处于开放时间；
- 最大提交次数未耗尽；
- 提交用户仍有课程资格。

版本变化返回 `409 ASSIGNMENT_VERSION_CHANGED`。前端保留正文和已上传附件，提示刷新后重试。

### 3. 富文本正文与反馈

- 作业正文渲染发布版本的 `contentDoc`，缺失时回退 `contentText`。
- 批改历史返回并渲染 `feedbackDoc`，缺失时回退 `feedback`。
- 两者都经过 `sanitizeAssignmentDoc` 白名单清洗并转换为 React 节点，不使用 `dangerouslySetInnerHTML`。
- 学员批改列表只返回 `invalidated_at IS NULL` 的记录，不暴露撤回人和撤回原因。

### 4. 作业附件授权

`POST /api/me/assignment-version-attachments/:attachmentId/access` 只返回短期 R2 签名地址，并要求登录、同源写请求和对象级授权：

- 当前发布版本附件：免费课程或持有有效课程资格的学员可访问；
- 历史版本附件：只有本人存在绑定同一 `assignmentVersionId` 的历史提交时可访问；
- 草稿版本、他人历史提交和永久存储地址均不暴露。

提交附件继续沿用私有资产所有权校验、数量、单文件大小、总大小和 MIME 白名单。

## 三、调度与历史语义

- `availableFrom` 未到：`409 ASSIGNMENT_NOT_AVAILABLE`。
- `dueAt` 已过：允许提交并不可变记录 `isLate = true`。
- `maxAttempts` 耗尽：`409 SUBMISSION_ATTEMPT_LIMIT`。
- 课程资格结束：可查看本人历史提交和有效批改，不可新建提交或访问当前受限内容。
- 课程重新发布：旧 `courseVersionId` 页面仍可查看旧正文，响应标记 `isCurrentCourseVersion=false`，不显示新建提交入口。
- 作业版本行和课程版本行均不可变；发布新内容必须创建新版本。

## 四、相关实现

- 发布生命周期：`src/modules/courses/lifecycle-service.ts`
- 学员课程与小节：`src/modules/learning/service.ts`
- 提交与批改：`src/modules/submissions/service.ts`
- 作业附件授权：`src/modules/media/download-service.ts`
- 学员作业 UI：`src/components/learner/assignment-workspace.tsx`
- 安全文档渲染：`src/components/learner/restricted-doc.tsx`

## 五、禁止事项

- 不得恢复无课程范围的全局 `GET/POST /api/admin/assignments`。
- 不得从 live 草稿表拼接公开或学员课程结构。
- 不得允许客户端省略版本校验后静默绑定最新作业版本。
- 不得暴露草稿版本、他人提交、教师邮箱、撤回批改或永久 R2 URL。
