# 作业媒体生命周期修复规格 v1

> 状态：`FROZEN / IMPLEMENTED`（2026-08-11 冻结意图，阶段 1-3 实现完成并同步状态）
>
> 修订：2026-08-11 依据外部评审意见修订——P1-1/P1-2 必须修改项已并入 §4.1/§6；P2/P3 事实修正与决策已并入对应章节。2026-08-12 实现完成，状态更新为 `IMPLEMENTED`。
>
> 涉及既有文档：本规格在冲突处取代 `docs/specs/teacher-assignment-workflow.md` §14 的“删除与清理”行为描述、`docs/specs/media-upload-limits-v2.md` §2.2 的“作业图片并排：另行处理”条款；旧文档保留原文，冲突处以本文档为准。

## 1. 背景与目标

2026-08-11 对管理与学员端作业全链路做只读排查（代码 + 双账号线上验证），确认以下问题：

- **P1 作业媒体无法删除**：前端无删除入口（上传托盘“移除”只做本地过滤，正文“移除媒体”只删除节点）；后端无作业域 DELETE 端点；通用媒体库删除对被 `assignmentVersionAttachment` / `submissionAttachment` 引用的资产强制 `409 RESOURCE_IN_USE`，而作业版本不可变导致引用永久存在。
- **P1 删除作业不释放媒体**：`softDeleteAssignment` 只软删作业，版本附件行保留，媒体被永久引用且 TTL 清理不会回收。
- **P2 图片无法并列排放**：`assetImage` 为 block 原子节点，编辑/只读/批改均渲染为块级；`width`/`align` 属性存在但未落地；文档模型无行容器。
- **P2 学员端看不到开放/截止/最大提交次数**：`learnerAssignmentSummary` 不返回这些字段，UI 无展示；服务端仅在提交时按 `availableFrom` / `maxAttempts` 拒绝（`dueAt` 不拒绝，迟到只打 `isLate` 标记）。
- **P2 学员端“限额见页面提示”为空头文案**：页面实际无任何限额提示。
- **P3 管理端上传托盘对处理中视频无取消入口**（学员端有，管理端无）。
- **P3 假删除不释放配额**：被“移除”的孤儿资产仍计入 100 个 / 1GB in-flight 配额，直到 24h 清理。

目标：作业媒体具备“**未绑定可删、已绑定不可删且提示明确**”的生命周期；图片支持并排；补齐学员端作业可见性与限额/截止提示；修复删除作业后的媒体泄漏；统一管理端/学员端取消与删除语义。

## 2. 范围与边界

### 2.1 REQUIRED

- 作业域媒体删除端点（管理端 + 学员端），仅允许删除未被任何版本/提交引用的资产；删除事务**必须先锁资产行**，锁内完成作用域/引用检查与软删。
- 前端上传托盘“移除”改为真删除；正文“移除媒体”明确为“仅从正文移除”。
- 删除成功时同步移除正文中同 `assetId` 节点，避免悬挂引用。
- 新增块级图片行容器节点 `assetImageRow`（编辑、只读、批改、服务端校验、HTML 投影、剪贴板全链路）。
- 学员作业摘要返回开放/截止/最大提交次数，UI 展示截止时间与剩余次数。
- 学员端与编辑页真实限额提示；提交不可修改提示。
- 管理端新增**作业域**取消处理中视频路由（`assignments.write`，与学员端对称），上传托盘调用该路由。
- `softDeleteAssignment` 级联解除“无提交历史版本”的附件引用；仍有提交的版本保留附件行，保证学员历史题目图片可用。
- 提交 `documentSchemaVersion` 统一为 2：前端提交时携带；缺失时服务端按正文内容自动判定。
- 文档 schema 版本 bump 到 2，兼容读取版本 1。
- 前端关键行为纳入自动化测试（组件/契约测试），权限映射表同步新路由。

### 2.2 非目标（DECIDED）

- 不改变版本不可变契约：已保存到任何版本/提交的资产仍不可删除；不引入“删除历史版本”或“解除已绑定引用”。
- 不改造通用媒体库 `/api/admin/media-assets` 的删除语义与页面。
- 不引入 inline 图片节点方案（`assetImage` 保持 block），避免 ProseMirror 同一节点 block+inline 的 schema 兼容风险与历史文档迁移。
- 不改 Submission 不可编辑/撤回/删除的冻结契约（`teacher-assignment-workflow.md` §12）。
- 不新增通用媒体中心；作业媒体管理仍在作业编辑页内完成。
- **不新增“本作业未绑定媒体”列表端点**：未绑定孤儿资产只在当前编辑会话内可见；刷新后靠 24h TTL 清理（`ASSIGNMENT_MEDIA_PENDING_TTL_MS`）回收，管理端可经媒体库页人工删除（未绑定且未删时媒体库可删）。本规格只保证“会话内真删 + 删除后配额即时释放”。
- 允许位置**不含 blockquote**（现状 `ALLOWED_CHILDREN.blockquote = {text, hardBreak}`，`src/modules/assignments/policy.ts:104`；不扩大 blockquote 白名单，避免范围膨胀）。

## 3. 术语与真源

复用 `teacher-assignment-workflow.md` §2 术语：Media Asset / Assignment Version / Submission / Pending Review。

删除语义真源：

- 资产是否“可删”以引用表为准：`assignmentVersionAttachment`（任一版本，含历史）与 `submissionAttachment`（任一提交）命中即不可删。
- 删除动作真源：`media_asset.deletedAt` 非空视为已删；对象存储删除走现有 `deleteMediaAssetStorage`（source + HLS 前缀）补偿路径。
- in-flight 配额真源：`countScopeUnboundAssets`（`src/modules/media/assignment-upload.ts:229-277`），条件包括 `deletedAt IS NULL`、session 状态 ∈ `pending|completed`、`expiresAt > now`、`pendingExpiresAt > now`、未被版本/提交引用；`deletedAt` 非空即排除。

## 4. 数据与接口

### 4.1 作业媒体删除端点

**管理端**：`DELETE /api/admin/courses/{courseId}/assignments/{assignmentId}/media/{assetId}`（新增文件 `src/routes/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId.ts`）

- 权限：`requireCoursePermission(request, courseId, 'assignments.write')`（与现有作业媒体上传一致）+ `requireSafeMutationOrigin`。
- 前置校验（事务内，**顺序固定**）：
  1. `SELECT … FROM media_asset WHERE id=? FOR UPDATE`（**先锁资产行**，与 `deleteMediaAsset` 的锁序一致，`src/modules/media/management-service.ts:880-901`）；
  2. assignment 存在且 `courseId` 匹配——**查询不带 `deletedAt` 过滤**（作业软删后端点仍可用于清理该作业剩余未绑定媒体；仍需校验 `courseId` 匹配且 course 未删）；
  3. asset 未删除、`bucketClass='private-business'`、`sourceKey` 前缀 `assignment-media/`；
  4. 存在 `mediaUploadSession`：`scopeType='assignment'`、`scopeId=assignmentId`、status ∈ `pending | completed | failed | expired | cancelled`；
  5. 归属校验（显式决策）：`hasPermission(actorId, 'media.write')` 的管理员可删该作业作用域内任意未绑定资产；非管理员（教师）必须 `session.actorId === actorId && asset.ownerUserId === actorId`，否则返回 `NOT_FOUND`。对齐 `confirmDirectVideoUpload` 的 `allowAdminOverride` / `canOverrideSession` 模式；
  6. 存在 active `media_job`（pending/running）→ `409 MEDIA_ASSET_BUSY`（提示先取消处理）；`session=pending` 且无 active job（confirm 前视频）→ 允许删除：取消会话并软删资产；
  7. 在持有行锁后执行引用检查（`findMediaReference` 语义：`assignmentVersionAttachment` / `submissionAttachment`）→ 命中返回 `409 RESOURCE_IN_USE`。
- 事务动作：软删 `media_asset`（`deletedAt=now`，`UPDATE … WHERE deletedAt IS NULL` 需 returning 校验命中）；对应 session 置 `cancelled`；写审计 `assignment.media.delete`。
- 事务提交后：调用 `deleteMediaAssetStorage` 补偿清理（source + HLS 前缀）；失败写 `systemAlert` 并返回 `MEDIA_STORAGE_CLEANUP_FAILED`。
- 幂等：已 `deletedAt` 的资产重复删除返回成功（与 cancel-processing 幂等语义一致）。
- kind：**支持 `image` / `video` / `attachment` 三种**。不得复用 `deleteMediaAsset` 的查询核心（其 `inArray(kind, ['image','video'])` 白名单会把 attachment 判为 NOT_FOUND）；对象清理复用 `deleteMediaAssetStorage`（对 `assignment-media/{userId}/{assetId}/…` 前缀按 `segments[2] === assetId` 判定，附件只删 sourceKey，`management-service.ts:324-336`）。
- 配额：删除后资产立即移出 in-flight 配额统计（`deletedAt` 非空即被排除）。

**学员端**：`DELETE /api/me/assignments/{assignmentId}/media/{assetId}`（新增文件 `src/routes/api/me/assignments/$assignmentId/media/$assetId.ts`）

- 权限：`requireActiveSessionUser` + `requireSafeMutationOrigin`（与学员端所有现有写路由一致）+ `assertLearnerAssignmentMediaScope`（已发布、可访问、**未到开放时间拦截；迟到仍允许**，`dueAt` 不拦截）+ `asset.ownerUserId === user.id`。
- 其余校验（含先锁行）、事务动作、补偿清理与上同。

**实现位置**：`src/modules/media/assignment-upload.ts` 新增 `deleteAssignmentMediaAsset`（事务核心 + 清理，锁序对齐 `deleteMediaAsset`）；两个路由文件为**新增**，不是给现有文件加 handler。

### 4.2 删除作业释放媒体

`softDeleteAssignment`（`src/modules/assignments/service.ts:925`）事务内，在绑定小节校验之后、软删作业之前：

- 取该作业全部 `assignmentVersion.id`；
- 区分“有提交历史的版本”与“无提交历史的版本”：`submission.assignmentVersionId` 命中的版本**保留** `assignmentVersionAttachment` 行（学员历史题目图片仍可用）；其余版本 hard delete 其全部附件行；
- 审计 `assignment.delete` 的 `afterJson` 增加 `releasedMediaCount`（实际 hard delete 的附件行数）。

效果：仅被“无提交历史版本”引用的媒体变为未绑定 → 可被作业域/媒体库删除或 TTL 清理；被提交引用的媒体保留（学员历史完整）。

### 4.3 学员作业摘要字段

`learnerAssignmentSummary`（`src/modules/submissions/service.ts:305`）返回的 `assignment` 增加：

- `availableFrom: string | null`（ISO）
- `dueAt: string | null`（ISO）
- `maxAttempts: number | null`

`LearnerAssignment` 类型（`src/lib/learner-academy.ts`）同步。提交列表响应不变：剩余次数由前端用 submissions 列表计算（`maxAttempts - 已提交数`，`maxAttempts=null` 显示“不限”）。

### 4.4 图片行节点 `assetImageRow`

文档模型（block 容器）：

```json
{
  "type": "assetImageRow",
  "attrs": { "align": "center" },
  "content": [
    { "type": "assetImage", "attrs": { "assetId": "…", "width": 360 } }
  ]
}
```

- `attrs` 仅 `align`（`left | center | right`，默认 `center`）；宽高由子 `assetImage.width` 决定，行节点不保存。
- content：1–4 个 `assetImage`（atom block），不允许其他节点，不允许空行。
- 允许位置：`doc` / `tableCell` / `listItem`（**不含 blockquote**，见 §2.2）。

实现位置清单（REQUIRED，逐项落地）：

- `src/components/editor/assignment-editor.tsx`：
  - `assetImageRow` 扩展（`group: 'block'`，content `assetImage+`，renderHTML `<div data-asset-row="image">`，parseHTML 对应）；
  - **NodeView 必须提供 `contentDOM`** 以渲染子 `assetImage`（现有 `assetImage` 是 `atom:true` React NodeView，`assignment-editor.tsx:365/387-389`）；容器外层 flex，子图按 `width` 或均分；
  - 行内单图选择/删除交互（backspace 逐图删除、点击选中单图）；
  - 工具栏“并排图片 / 取消并排”：合并选中多个 `assetImage` 为行、行内拆回块级；
  - 一次上传/粘贴 2–4 个图片文件 → 自动插入一个 `assetImageRow`；单张仍插入块级 `assetImage`；
  - `DOC_NODE_TYPES`（`assignment-editor.tsx:1368-1386`）与 `sanitizeEditorDoc`（`1523-1552`）增加行节点——**必须在行节点落地前同步加白名单**，否则 sanitize 会把行节点整棵丢弃；
  - `clipboardStructureError` 支持行协议（含行内 assetImage 校验，拒绝无 assetId 的行）。
- `src/components/editor/readonly-doc.tsx`：`Block` 增加 `assetImageRow`，渲染 flex 行（子图不换行、按 width 或均分）。
- `src/modules/assignments/policy.ts`：
  - `DOC_NODE_TYPES` / `ALLOWED_CHILDREN` / `assertNodeAttrs` 增加行节点与子节点约束（数量 1–4、仅 assetImage、attrs 仅 align）；
  - `collectText`（`policy.ts:601-619`）增加行节点分支（无文本，但补换行分隔或显式忽略）；
  - `nodeToHtml` 渲染 `<div data-asset-row="image">…</div>`；
  - `ASSIGNMENT_DOC_SCHEMA_VERSION = 2`。
- 提交 schema 版本契约：前端提交携带 `documentSchemaVersion = ASSIGNMENT_DOC_SCHEMA_VERSION`；服务端 `createSubmission` 在缺失时按正文内容判定（含 `assetImageRow` → 2，否则 1）；`assertSubmissionDocumentSchemaVersion`（**位置：`src/modules/submissions/policy.ts:146-153`**）继续接受 ≥1，兼容旧文档与旧客户端。
- `src/routes/admin/-grading-review-dialog.tsx` 经 `ReadonlyDoc` 自动生效，不单独改；验收需覆盖批改页行渲染。

### 4.5 管理端取消处理中视频（作业域）

- 新增作业域取消路由：`POST /api/admin/courses/{courseId}/assignments/{assignmentId}/media/{assetId}/cancel-processing`（**新增文件**）。
- 权限：`requireCoursePermission(request, courseId, 'assignments.write')`（与作业上传一致，**不要求 `media.write`**，避免自定义角色“有 assignments.write 无 media.write”时无法取消）+ `requireSafeMutationOrigin`。
- 内部复用 `cancelProcessingMediaAssetInTransaction`（`src/modules/media/management-service.ts`），事务后 `deleteMediaAssetStorage` 补偿清理，语义与学员端 `cancel-processing` 一致。
- 前端上传托盘 processing 项：admin scope 显示“取消”，调用该新路由；成功后置 `cancelled` 并移除。**不再直接调媒体库 `/api/admin/media-assets/{assetId}/cancel-processing`（`media.write`）**。

## 5. 前端行为契约

- 托盘“移除”（ready/error）：调 DELETE；成功后从列表移除并**同步删除正文中同 `assetId` 节点**；`409 RESOURCE_IN_USE` 提示“已被版本/提交引用，无法删除”；网络失败保留行可重试；**error 项无 `assetId` 时只做本地移除**（资产未落库）。
- 托盘“移除”（uploading）：保持 abort（非视频 multipart 未落库；视频走既有 `video/cancel`）。
- 正文节点“移除媒体”改文案为“从正文移除”，仅 `deleteNode()`，不调删除接口；tooltip 注明“不影响已保存的历史版本”。
- 学员提交区新增：开放/截止时间、剩余提交次数、真实限额提示（图片/视频/附件合计最多 100 个、合计 ≤1 GB）、“提交后不可修改或撤回”。
- 编辑页上传列表新增：配额实时提示（可用/已用），删除后即时刷新。
- 提交请求携带 `documentSchemaVersion = ASSIGNMENT_DOC_SCHEMA_VERSION`（见 §4.4）。

## 6. 验收

- 管理端：对未绑定作业媒体 DELETE 成功，对象被清理，配额立即释放，正文同 id 节点被移除，审计 `assignment.media.delete` 落库；重复 DELETE 幂等成功。
- 管理端：对已保存版本引用的媒体 DELETE 返回 `409 RESOURCE_IN_USE`；学员提交引用的媒体同样 409。
- **并发契约测试（P1-1）**：“删除 vs 保存版本”和“删除 vs 提交”两个方向：删除先锁行 → 保存/提交的 claim（`WHERE deletedAt IS NULL` 守卫）失败并返回 `ASSIGNMENT_MEDIA_NOT_READY` / `SUBMISSION_ATTACHMENT_INVALID`；保存/提交先提交 → 删除返回 `409 RESOURCE_IN_USE`。两者都不得产生“新版本/新提交引用已软删资产”。
- **作业软删后（P1-2）**：无提交历史的作业删除后，其剩余未绑定媒体仍可经作业域 DELETE 或媒体库删除（409 消失）；有提交历史的作业，提交引用媒体仍 409。
- **kind 覆盖（P2-1）**：PDF/DOCX 等 `attachment` 未绑定可删；对象清理只删 sourceKey。
- **权限矩阵（P2-2）**：教师（无 `media.write`）只能删 `session.actorId === 自己` 的未绑定资产，删他人返回 NOT_FOUND；管理员可删作业作用域内任意未绑定资产；学员端只能删本人资产。
- **管理端取消（P2-3）**：仅 `assignments.write` 的角色（无 `media.write`）能取消作业处理中视频；取消后资产 `failed + MEDIA_JOB_CANCELLED` 且对象被清理。
- **session 状态覆盖（P2-4/P3-8）**：`pending`（confirm 前无 job）可删；`completed/failed/expired/cancelled` 未引用可删；有 active job 返回 `409 MEDIA_ASSET_BUSY`；`failed` 资产未引用可删。
- 学员端：作业详情返回 `availableFrom/dueAt/maxAttempts`；UI 展示截止时间与剩余次数；`maxAttempts=null` 显示“不限”。
- 图片行：编辑态插入/合并/拆分可用；一次上传 2–4 张自动成行；只读页、学员提交历史、批改页均并排渲染；单张图仍为块级。
- 文档校验：含 `assetImageRow` 的正文可保存/提交；非法行（空行、>4 张、混入非图片节点、出现在 blockquote 内）被服务端拒绝；schema 版本 1 的历史文档可正常加载渲染；**提交记录版本号为 2**（前端携带或服务端按内容判定，二者至少一个生效并有契约测试）。
- **前端测试（P2-12）**：托盘删除→正文节点同步移除、409 提示、学员摘要字段渲染、管理端取消按钮，各至少一条组件/契约测试；权限映射表（`tests/admin-write-permissions-contract.test.ts` 等）同步新增两条 DELETE 路由与一条 cancel 路由。
- 既有契约测试全绿：`pnpm check`（format + typecheck + test）、`pnpm test:backend`、最终 `pnpm verify`。

## 7. 实施流程

按“契约 → 后端 → 前端 → 学生端 → 验证 → 运维”推进；**功能按阶段叠加、每阶段可独立部署**；文档变更与代码变更在**同一阶段内同 commit**（满足 AGENTS.md docs_sync）。

- **阶段 0：冻结本规格（本 commit）**。只新增规格文档，不改代码。
- **阶段 1：后端契约（含文档同步）**
  - `deleteAssignmentMediaAsset` + 两条 DELETE 路由（先锁行、归属校验、attachment 支持、幂等、作业软删后可用）；
  - 作业域管理端 cancel 路由；
  - `softDeleteAssignment` 级联释放（有提交历史的版本保留）；
  - `learnerAssignmentSummary` 新增字段 + 类型；
  - `ASSIGNMENT_DOC_SCHEMA_VERSION = 2` 与 `assetImageRow` 服务端校验（policy.ts）先行落地；
  - 提交版本号契约（前端携带或服务端按内容判定）；
  - 契约测试：删除语义、并发（删除 vs 保存/提交）、幂等、409、配额释放、权限矩阵、schema 版本、行节点校验、作业软删后删除；
  - 文档同步：`API.md`（两条 DELETE + 一条 cancel）、`MEDIA.md`、`DATA_MODEL.md`、`teacher-assignment-workflow.md` §14、`media-upload-limits-v2.md` §2.2。
  - 门禁：`pnpm test:backend` + `pnpm check`。
- **阶段 2：前端删除与提示（含文档同步 + 前端测试）**
  - 托盘真删 + 正文节点同步移除 + “从正文移除”文案；
  - 管理端 processing 取消按钮（新作业域路由）；
  - 学员端截止/剩余次数/限额/提交不可修改提示；
  - 提交携带 `documentSchemaVersion`；
  - 组件/契约测试：托盘删除→节点移除、409 提示、摘要字段渲染、取消按钮；
  - 门禁：`pnpm check` + 相关契约测试。
- **阶段 3：图片行节点（含文档同步 + 测试）**
  - 编辑器扩展（contentDOM、工具栏、多图自动成行、剪贴板、sanitize 白名单同步）；
  - 只读渲染 + 批改页覆盖；
  - 服务端校验与 HTML 投影；
  - 新增文档校验测试（合法/非法行、schema 版本 1 兼容、提交版本号 2）；
  - 文档同步：`teacher-assignment-workflow.md` §6、`API.md`/`DATA_MODEL.md` 行节点说明；
  - 门禁：`pnpm check`。
- **阶段 4：端到端验证**
  - 本地/生产前：发布一个作业，用管理端上传并排图片、删除资产；学员端作答、上传、提交、查看历史与批改冒烟；
  - 门禁：`pnpm verify`。
- **阶段 5：运维**
  - 发布现有作业（2-1），验证学员端可见；存量孤儿媒体走既有 24h TTL 清理或媒体库人工删除。

约束：每个阶段只改本阶段文件；发现范围外问题停下重新评审；文档变更与代码变更同 commit（同一阶段内）；`pnpm check` 不通过不得进入下一阶段。

## 8. 文档同步清单

- `docs/specs/teacher-assignment-workflow.md`：§14 增加作业域删除端点、先锁行语义、“删除作业释放版本引用（有提交历史的版本保留）”条款；§6 增加 `assetImageRow` 节点定义与约束。
- `docs/specs/media-upload-limits-v2.md`：§2.2 移除“作业图片并排：另行处理”条目（该文字只存在于本文档，`docs/backend/ROADMAP.md` 无此标记，不虚构 ROADMAP 条目）。
- `docs/backend/API.md`：新增两条 DELETE 端点 + 一条作业域 cancel 端点、权限、错误码（`RESOURCE_IN_USE` / `MEDIA_ASSET_BUSY` / `MEDIA_STORAGE_CLEANUP_FAILED` / `NOT_FOUND`）。
- `docs/backend/MEDIA.md`：“删除和清理”章节补充作业域删除（先锁行）、删除作业释放、配额即时释放、attachment kind 清理。
- `docs/backend/DATA_MODEL.md`：`assignmentVersionAttachment` 生命周期说明（无提交历史版本在作业删除时 hard delete；有提交历史版本保留）。
- `docs/backend/ROADMAP.md`：按实际代码状态补充/更新“作业域删除/取消端点、图片并排”完成记录；若无对应条目则新增，不虚构既有标记。
