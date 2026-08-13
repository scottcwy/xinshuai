# 学员侧稳定性修复规格 v1

> 状态：`FROZEN`（实现：R1–R9 `IMPLEMENTED`；2026-08-13 冻结意图，R1–R9 已全部实现，待生产人工验收后更新为 `VERIFIED`）
>
> 实施记录：2026-08-13 完成剩余收尾：同步 `media-task-cancel-v1.md` 状态为 `IMPLEMENTED`；`assignment-editor-async-video-binding-v1.md` 追加 R1/R2 增量（实现）并维持整体 `PLANNED`；SPC 补 R2-b 边界说明；`tests/editor-assignment-contract.test.ts` 补 R1 静态契约断言。生产人工验收与 `VERIFIED` 状态待部署后完成。
>
> 实施记录：2026-08-13 完成 R3/R5/R8 代码实现：课程目录「已看」标签（`learner.course.watched`）、`completed:false` 显式取消完成（`learning/service.ts` 三态 upsert + `policy.mergeCompleted` 语义 + `DATA_MODEL.md`/`API.md` 同步 + 进度契约测试更新）、资格页「课程已下架 + 短 ID」兜底（`learn/access.tsx`）。至此 R1–R9 全部 `IMPLEMENTED`。
>
> 实施记录：2026-08-13 完成 R1/R2/R4/R6/R7/R9 代码实现（见 §7 阶段 1 批次）：媒体插入去选中与追加语义、confirm 状态看门狗 `UPLOAD_CONFIRM_WATCHDOG_MS=60s`、error 项可取消/移除（409 分支提示）、提交区原因上浮、空正文禁用提交、播放器 30s 看门狗与重试、提交二次确认、`learner.*` i18n 键。契约测试 `tests/editor-assignment-contract.test.ts` 已随 R4 更新。R3/R5/R8 未在本批实现，保持 `PLANNED`。
>
> 修订：2026-08-13 依据外部评审修订——R2 问题陈述与验收按代码现状重写（30s 请求超时与 60s 状态看门狗分层、error 项处置断链、提交区原因上浮）；R5 显式标注对 `DATA_MODEL.md` / `learning/service.ts` 单调 OR 的 delta；P2-1 字段来源改为已定位（`course-outline.tsx`）；删除 R2 夹带的类型校验条款；R1/R3 验收措辞修正；多语言文案明确走 `learner.*` 键；状态行按词表惯例改为 `FROZEN`（实现：`PLANNED`）。
>
> 来源：2026-08-13 生产环境学员账号（c2794692336@163.com）只读 + 受控写勘测；全部复现为该账号实测记录，非推测。
>
> 关联规格：`docs/specs/teacher-assignment-workflow.md`（§6 Tiptap 媒体节点、§12 学员提交、§13 视频播放与下载、§14 媒体删除与清理）、`docs/specs/assignment-editor-async-video-binding-v1.md`、`docs/specs/assignment-media-lifecycle-fix-v1.md`、`docs/specs/media-task-cancel-v1.md`、`docs/specs/media-processing-timeout-ttl-v1.md`、`docs/specs/media-upload-limits-v2.md`（§2.1 `ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60 min`）。
>
> 本文档是本批 9 项缺陷的唯一实施规格；对既有规格的增量（delta）在对应条目显式标注，实现时在同一提交内同步既有规格的状态与措辞。

## 1. 目标

修复生产学员侧看视频、写作业、交作业链路上已实测的 9 项缺陷（2 项 P1、7 项 P2），核心是保证：学员插入的媒体不会被静默丢弃、媒体上传失败态可恢复且原因可见、学员端提示与实际行为一致。不改变 Submission 不可撤回的既有契约，不重构编辑器。

## 2. 背景与事实（生产复现记录）

### 2.1 P1-1 编辑器媒体节点被静默替换（复现 2 次）

- 路径：作业编辑器「上传图片」→ 不做任何操作 →「上传视频」（AIGC视频实战营 2-1 作业，独立作业页）。
- 结果：正文只保留视频节点，之前插入的图片节点消失；上传列表仍显示图片文件（「就绪」），计数不减少。
- 反向路径（先传视频再传图）同样只保留最后插入的媒体。
- 对照：上传图片后先打字（光标离开媒体节点）再传视频，图片与视频可共存。
- 结论：上传动作把「仍处于选中态的上一媒体节点」按编辑器替换语义静默替换；无任何提示；被替换文件仍留在上传列表，学员误以为会随提交生效。
- 已提交的一次真实提交（2026/08/13 13:07）实测仅包含正文引用的媒体（图片+视频），与 `teacher-assignment-workflow.md` §12「客户端提交的附件列表不是安全真源，服务端按 content_doc 提取」一致——因此「上传列表有文件但正文没有」= 该文件不会随作业提交。

### 2.2 P1-2 视频上传失败态处置断链、提交区不显示原因（复现 1 次）

- 路径：作业编辑器「上传视频」上传 2.2KB 无音轨 mp4。
- 代码现状（已核对）：
  - confirm 请求走 `src/lib/api-client.ts` 非上传请求 30s 超时（`DEFAULT_TIMEOUT_MS = 30_000`，超时抛 `ApiError('TIMEOUT')`）。
  - confirm 响应断言 `assertAssignmentVideoConfirmResponse`（`src/components/editor/media-upload.ts`）：资产状态不是 `processing` 时 **立即 throw**「视频已上传，但资产尚未进入处理中状态」，该项进入 `error`。
  - error 项的处置：`removeUpload` 在已有 `assetId` 时调作业域 DELETE（`deleteAssignmentMediaUpload`），删除失败（如资产实际为 `processing` 时返回 `409`）**保留行并向上抛错**；`cancelProcessing` 的本地守卫 `item.status !== 'processing'`，**error 项无法取消** → error 项既不能取消、删除又 409，恢复断链。
  - `retryUpload` 只做本地移除后重传同一文件（新建资产），不清理服务端残留资产。
  - `hasPendingUploads` 把 `error` 计入 `busy`（`assignment-workspace.tsx`），提交按钮禁用并只显示通用「媒体上传进行中，暂不能提交。」，**不上浮具体失败项与原因**。
- 实测结果：该项长期停在「视频已上传，但资产尚未进入处理中状态」，观察 65 秒+ 不恢复；提交区显示「媒体上传进行中，暂不能提交」，无具体原因；仅上传行的错误文案可见。
- 对照：上传标准 H.264+AAC 的 35KB mp4，约 8 秒内「就绪」并嵌入正文。
- 结论：真正的缺口是 ① 提交区不展示失败原因；② error 项处置断链（不能取消、删除 409）；③ confirm 请求挂起虽有 30s api 超时但超时后的状态机与清理语义未成文。`processing → ready` 长转码（60 min 就绪轮询、最长 4h、自动重试）已由 `media-upload-limits-v2.md` §2.1 / `media-processing-timeout-ttl-v1.md` / `media-worker-size-budget-v1.md` 覆盖，不在本节范围。

### 2.3 P2 观察（各一条事实）

- P2-1 课程目录计时数字误导：`course-outline.tsx` 在 `progress.state === 'in-progress'` 时渲染 Timer 图标 + `formatPosition(progress.positionSeconds)`——该数字**已定位为续播位置（已看/续播秒数）**，不是课时时长。1-1 显示过 0:04、0:21（真实视频 52:12），2-1 显示 0:01（真实 28:40）；未看过的课不显示。问题在于 UI 无标签说明，学员误读为课时时长。
- P2-2 作业参考视频只能下载、不可在线播放：作业题目「视频生成」示范被包在下载链接里，文案「当前浏览器无法加载该视频，请点击下载后查看」；实测该视频元素可正常加载（readyState=4）。与 `teacher-assignment-workflow.md` §13「点击首帧打开 inline 播放 URL，另提供独立下载入口」不符。
- P2-3 「标记为已完成」无撤销：完成 1-1 后按钮变禁用态「已完成 · 完成于 2026/08/13 13:01」，学员误点无法恢复，只能找管理员。
- P2-4 提交按钮空正文时可点：点击后才提示「请先填写提交正文。」，按钮无 disabled 状态。
- P2-5 视频「正在准备视频」耗时 15–20 秒：1-1、2-2 实测桌面/移动端均需 15–20 秒才可播放，期间无进度提示，学员容易误以为卡死。
- P2-6 课程资格页「课程信息暂不可用」只显示裸课程 ID（如 87e00dac-…），观感差。
- P2-7 提交无二次确认：正文区有「提交后不可修改或撤回」文案，但提交按钮无确认弹窗，误交后学员端无任何撤销路径。

## 3. 范围与边界

### 3.1 REQUIRED（P1）

- R1（P1-1）作业编辑器媒体插入不允许静默替换：
  - 上传（图片/视频）完成并绑定节点后，编辑器必须把选区移动到新节点之后（取消对媒体节点的选中），后续上传一律「追加到当前光标后」。
  - 若检测到当前选区是媒体节点，先移动选区再插入，不得走「替换选中节点」路径。
  - 上传列表增加语义标注：「仅正文中引用的媒体会随作业提交」（与 §12 服务端提取契约对齐；列表与正文允许分歧，但必须明示）。
  - delta：扩展 `assignment-editor-async-video-binding-v1.md` 的「插入位置恢复失败时不得静默丢弃媒体引用」到普通正文多媒体插入；实现时更新该 spec 对应条目。
- R2（P1-2）媒体上传失败态可恢复、原因上浮提交区：
  - **R2-a 提交区原因上浮**：`busy`（含 error/uploading/processing 项）时，提交区必须显示具体原因与指引（如「有上传项处理失败/进行中：N 项，请在上方处理后再提交」），不再只显示通用「媒体上传进行中，暂不能提交。」；error 项的具体消息保持在 UploadRow（现状）。
  - **R2-b error 项按资产实际状态提供处置**：
    - 资产实际为 `processing`：error 项提供「取消处理」（复用既有 `cancel-processing` 接口；`cancelProcessing` 本地守卫放宽为「有 `assetId` 即可尝试取消」，结果以服务端状态为准），取消成功后（`failed + MEDIA_JOB_CANCELLED`）可正常移除。
    - 资产实际为 `uploading`/未确认：提供「移除」（本地移除；若服务端 DELETE 返回 409，提示「媒体正在处理，请先取消或稍后重试」并引导取消）。
    - 资产已 `ready`：沿用现有 DELETE 语义移除。
    - 边界：confirm 响应未进入 `processing` 时，客户端拿不到 `assetId`（`assertAssignmentVideoConfirmResponse` 先抛错），该 error 项只提供「移除」以解除提交锁定；服务端残留资产由既有 pending TTL 清理（§14），不提供「取消」。
  - **R2-c confirm 挂起看门狗**：明确两层计时语义——
    - 请求级：confirm POST 沿用 `api-client` 30s 超时（`DEFAULT_TIMEOUT_MS`），超时后请求 abort、未确认会话按现有 `video/cancel`（sessionId）清理，上传项进入 error；若服务端已落库资产，按 R2-b 按实际状态处置。
    - 状态级：新增 `UPLOAD_CONFIRM_WATCHDOG_MS = 60_000` 看门狗，作为请求级超时之上的兜底，**仅覆盖 confirm 请求挂起**（请求未在 30s 内 abort 的异常路径），确保 ≤60s 进入明确失败态并走未确认会话清理；confirm 成功但响应资产非 `processing` 由 `assertAssignmentVideoConfirmResponse` **即时失败**（严于 60s）；`processing → ready` 保持 60 min 就绪轮询（`ASSIGNMENT_VIDEO_READY_TIMEOUT_MS`），不设短超时。
    - 优先级：30s 请求超时先触发（单次请求）；60s 看门狗兜底状态不推进；`processing → ready` 仍由既有 `ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60 min` 轮询负责，不设短超时。
  - 非目标：**不新增** MIME/扩展名/空文件校验（`validateAssignmentUploads` 已实现，见 §3.3）。
  - delta：补充 `assignment-editor-async-video-binding-v1.md` / `media-task-cancel-v1.md` 未覆盖的 error 项恢复语义与 confirm 状态看门狗；实现时同步 `media-task-cancel-v1.md` 状态（其 cancel-processing 路由与前端「取消」按钮已实现，见 §7）。

### 3.2 REQUIRED（P2）

- R3（P2-1）课程目录计时数字语义修正：
  - 字段来源已定位：`course-outline.tsx` 在 `progress.state === 'in-progress'` 时渲染 Timer + `formatPosition(positionSeconds)`。
  - 冻结展示语义为「已看/续播位置」，增加标签或图标区分（如「已看 0:21」/ play 图标），不再伪装成课时时长。
  - 未看过的课不显示该数字（维持现状）。
- R4（P2-2）作业题目参考视频按 §13 渲染：
  - 只读正文视频显示首帧预览，点击打开短期 inline 播放 URL（沿用现有播放授权），另保留独立下载按钮。
  - 删除误导文案「当前浏览器无法加载该视频，请点击下载后查看」；仅在真实加载失败时显示错误并保留下载兜底。
  - delta：`teacher-assignment-workflow.md` §13 已定义该语义，本项为对齐实现，不改 §13。
- R5（P2-3）学员端「取消完成」：
  - 已完成小节提供「取消完成」入口（二次确认），服务端提供幂等取消能力；取消后课程进度统计即时重算（与「标记完成」对称）。
  - **delta（显式标注）**：放宽 `src/modules/learning/service.ts` `updateLessonProgress` 的单调 OR 语义——仅当显式 `completed: false` 时允许清空 `completed`/`completedAt`；position-only 上报（`completedInput` 未提供）保持不清空既有完成态。实现 commit 内同步 `docs/backend/DATA_MODEL.md`（“`completed_at` 只在首次完成时写入，普通进度上报不得清空”条款增加“显式取消完成除外”）与 `docs/backend/API.md`。
- R6（P2-4）提交按钮空正文禁用：
  - 正文为空（无有效 contentDoc）时提交按钮禁用并显示原因提示；非空才可点（保留现有点击校验兜底）。
- R7（P2-5）播放器准备状态可感知：
  - 「正在准备视频」期间显示进度/文案说明（可能耗时数十秒）；设置 `VIDEO_PREPARE_TIMEOUT_MS = 30_000` 看门狗（状态级，播放器准备/取流之上），超时显示「加载失败，请重试」+ 重试按钮（重试重新走取流），不再无限转圈。与既有 HLS 播放器 error 态重试不冲突（播放器 error 态已有重试，本项补的是「正在准备」阶段的状态级兜底）。
- R8（P2-6）课程资格页课程名兜底：
  - 「课程信息暂不可用」改为展示兜底名称（如「课程已下架」+ 课程 ID 后 8 位），不展示裸 UUID。
- R9（P2-7）提交二次确认与误交引导：
  - 提交前弹确认（含「提交后不可修改或撤回」），并提供「如需撤销请联系客服/管理员」引导；不改变提交接口语义，不提供学员端删除。

### 3.3 非目标 / 冻结边界（DECIDED）

- 不改变 Submission 不可编辑、撤回、删除的既有契约（§12）；误交只做确认与客服引导。
- 不改变 Worker 转码/扫描/重试流程（`media-processing-timeout-ttl-v1.md` 等覆盖）；R2 只修客户端状态机与提示。
- 不新增媒体状态枚举（沿用 `media-task-cancel-v1.md` 的 failed + errorCode 区分）。
- **不新增** MIME/扩展名/空文件上传前校验（`validateAssignmentUploads` 已实现 `media-upload.ts`，2.2KB mp4 属合法类型；本期不改变格式白名单）。
- 不改变 COS 直传、授权、对象清理语义（§14 不变）。
- 不新增数据库迁移；R5 若实现确需字段，先另行评审（本 spec 不预设）。
- 不借机重构编辑器、组件库或导航结构。
- 新增学员端文案（`assignment-workspace.tsx`、`hls-player.tsx`）走 `messages/en.json` + `messages/zh.json` 的 `learner.*` 键（对齐 `tests/learner-i18n.test.ts`）；共享组件（`assignment-editor.tsx`、`readonly-doc.tsx`）沿用现状硬编码中文（与既有共享组件行为一致，避免把 learner 语境混入 admin 复用组件）。

## 4. 决策（已冻结）

- R1：媒体上传后去选中（选区移到新节点之后），上传一律追加；替换仅允许用户显式选择旧节点后手动删除，不接受静默替换。
- R2：三层超时语义分层——confirm 请求级 30s（已有）→ 状态级看门狗 60s（新增，仅覆盖 confirm 请求挂起的兜底；confirm 成功但非 `processing` 由断言即时失败）→ 就绪轮询 60 min（已有，`processing → ready`）。error 项恢复以服务端资产实际状态为准，优先取消后删除；提交区必须上浮原因。
- R3：展示语义冻结为「已看/续播位置」并加标签；字段来源以 `course-outline.tsx` / positionSeconds 为准。
- R4：只读正文视频 = 首帧预览 + inline 播放 + 独立下载（对齐 §13）。
- R5：取消完成 = 学员端二次确认 + 服务端幂等取消 + 进度重算；仅显式 `completed: false` 清空，position-only 上报保持单调。
- R6：空正文禁用提交按钮（前端），服务端校验不变。
- R7：播放器准备看门狗 30s + 重试入口；不改变取流/签名链路。
- R8：资格页课程名兜底展示，不暴露完整 UUID。
- R9：提交前确认弹窗 + 客服引导；不新增学员端撤回能力。
- 文案：新增/修改文案全部走 `learner.*` i18n 键，中英对齐。

## 5. 数据 / 接口

- 权威文档：`docs/backend/API.md`、`docs/backend/DATA_MODEL.md`、`docs/backend/MEDIA.md`（实现增量同步）。
- 接口增量（以现有实现为准，禁止凭空造路径）：
  - R5：学员小节「取消完成」——复用/扩展现有学员完成接口与完成记录模型，幂等，返回稳定错误码；实现 commit 内同步 API.md 与 DATA_MODEL.md。
  - R2-b：复用既有 `POST /api/me/assignments/{assignmentId}/media/{assetId}/cancel-processing` 与作业域 DELETE（`assignment-media-lifecycle-fix-v1.md` §4.1）；无新接口。
  - R2-c：无新接口；前端常量 + 状态机。
  - R1/R3/R4/R6/R7/R8/R9：纯前端行为 + 文案（学员端 `learner.*` i18n、共享组件硬编码），无接口变化。
- 常量（实现位置以代码为准，以下为既有 spec 已点名的相关文件）：`src/components/editor/assignment-editor.tsx`、`src/components/editor/media-upload.ts`；新增 `UPLOAD_CONFIRM_WATCHDOG_MS = 60_000`、`VIDEO_PREPARE_TIMEOUT_MS = 30_000`；既有 `ASSIGNMENT_VIDEO_READY_TIMEOUT_MS = 60 min`（`media-upload-limits-v2.md` §2.1）与 `DEFAULT_TIMEOUT_MS = 30_000`（`api-client.ts`）不变。

## 6. 验收

- [ ] R1：自然流程「传图→传视频→传图」三个媒体节点在正文共存，且**均被正文引用**；列表标注「仅正文中引用的媒体会随作业提交」。
- [ ] R1 回归：表格单元格上传、图片并排（assetImageRow）、视频异步绑定（`assignment-editor-async-video-binding-v1.md` 验收项）不回归。
- [ ] R2-a：构造 error 项（如上传 2.2KB 无音轨 mp4 复现文件），提交区显示具体失败原因与指引，不再只有通用文案。
- [ ] R2-b：error 项在资产实际为 `processing` 时可「取消处理」（mock/真实复现：confirm 返回 processing 但客户端中断）；取消成功后该项可移除；DELETE 409 时提示可操作的处置路径。
- [ ] R2-c：mock confirm POST 挂起（不返回）→ 最迟 60s 内进入明确失败态（30s 请求超时优先触发；异常未触发时看门狗兜底）；超时后未确认会话按 sessionId 清理。
- [ ] R3：目录计时数字带明确标签（已看/续播），语义与 `positionSeconds` 一致，不再被误读为课时时长；未看过的课不显示。
- [ ] R4：作业参考视频可首帧预览、点击 inline 播放、独立下载；误导文案移除。
- [ ] R5：已完成小节出现「取消完成」，二次确认后完成态解除，进度即时回退；重复调用幂等；**契约测试：position-only 并发上报不改变已完成态（`completed: true` 保持），仅显式 `completed: false` 清空**。
- [ ] R6：空正文提交按钮禁用；输入后启用。
- [ ] R7：「正在准备视频」有进度/文案；30s 超时后出现「加载失败，请重试」，重试可用。
- [ ] R8：资格页不再显示裸课程 ID（显示兜底名称 + 短 ID）。
- [ ] R9：提交前出现确认弹窗（含不可撤回与客服引导文案）。
- [ ] i18n：新增/修改文案在 `messages/en.json` 与 `messages/zh.json` 的 `learner.*` 键对齐，`tests/learner-i18n.test.ts` 保持通过。
- [ ] 门禁：`pnpm check` 全绿；涉及媒体契约的改动跑 `pnpm test:backend`；最终 `pnpm verify`。
- [ ] 生产人工验收：用测试账号重跑 2.1/2.2 复现路径，确认不再复现。

## 7. 实施流程

- 阶段 0：冻结本规格（本 commit 仅新增/修订本文档，不改代码）。
- 阶段 1：实现（建议顺序：R1 → R2 → R4 → R6 → R7 → R9（纯前端、低风险）→ R3 → R5 → R8（含数据/接口/服务端））。同一提交内：更新本 spec 状态为 `IMPLEMENTED`；同步 `assignment-editor-async-video-binding-v1.md`、`media-task-cancel-v1.md`（其 cancel-processing 路由与前端「取消」按钮已实现，状态由 `PLANNED` 更新为 `IMPLEMENTED`）、`docs/backend/API.md`、`docs/backend/DATA_MODEL.md` 等受影响文档。
- 阶段 2：生产验收（按 §6 人工验收），通过后本 spec 状态更新为 `VERIFIED`。

## 8. 风险与回撤

- R1：影响编辑器插入/表格/并排行为 → 必须回归既有编辑器验收项；回撤范围 = 编辑器媒体插入相关文件。
- R2：看门狗阈值误判正常慢确认 → 只对「confirm 后未进入 processing」设 60s 阈值，不覆盖长转码（60 min 就绪轮询不变）；error 项取消/删除放宽可能引入竞态 → 以服务端资产状态为最终判断（取消 vs Worker 完成先到者胜，沿用 `media-task-cancel-v1.md`）。
- R5：取消完成与完成时间/进度统计一致性 → 幂等 + 进度重算；放宽单调 OR 只限显式 `completed: false`，position-only 上报不得清空（契约测试锁定）；若引入字段变更，回撤范围同步含迁移。
- R3：展示语义以 `positionSeconds` 为准，不再依赖未验证的时长字段。
- 回撤原则：改动集中在学员端编辑器/上传状态/完成接口/目录展示/资格页/提交确认与 i18n；还原对应文件即可，不覆盖用户并行改动。
