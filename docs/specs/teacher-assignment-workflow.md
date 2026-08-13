# 课程作业编辑、提交与批改冻结规格

> 状态：`FROZEN`  
> 冻结日期：2026-08-03  
> 权威范围：管理后台作业发布编辑器、学员作业编辑与上传、后台批改、待批改入口及权限。  
> 路径兼容：保留现有文件路径，避免已有文档链接失效。

本文件是冻结的目标契约，不是当前实现完成度快照。当前代码中的弹窗编辑器、正文外附件、学员 HTML 提交、Node 视频中转、R2/HLS 媒体流程以及现有上传限额，不代表本规格的目标行为。

本规格取代本文件旧版本中与以下内容冲突的规则：正文禁止内联媒体、学员端不在范围、视频必须通过现有转码流程、提交附件最多 5 个且合计 200MB。实现阶段必须同步 `docs/backend/API.md`、`docs/backend/DATA_MODEL.md`、`docs/backend/MEDIA.md`、`docs/backend/SECURITY.md` 及受影响的 ADR，不得让权威文档长期分叉。

> 2026-08-10：本文档中的媒体数量/大小限制（视频最多 5 个/单个 500MB/合计 500MB；非视频最多 5 个/单个 50MB/合计 50MB）已由 `docs/specs/media-upload-limits-v2.md` 取代：作业媒体合计最多 **100 个**、合计 **≤1 GB**，**不设单文件上限**。

## 1. 目标与范围

本批任务只处理四个范围：

1. 后台作业发布编辑器改造。
2. 学员端作业编辑与附件上传拆分。
3. 后台批改区媒体展示和原作业版本引用。
4. 待批改作业入口及管理员、教师权限控制。

完成后的主流程：

```text
教师进入独立编辑页
-> 使用 Tiptap 编写文本、表格和内联媒体
-> 保存不可变草稿版本
-> 发布指定版本
-> 学员读取发布版本
-> 使用同一编辑器基础能力提交文本、表格和内联媒体
-> 服务端创建不可变 Submission
-> 管理员或课程教师在统一待批改队列查看并批改
-> 从 Submission 打开其对应的原作业版本
```

本批不得扩展到课程解锁、AI 资讯、官网视觉、Logo、登录页、系统监控、通用媒体中心或其他无关需求。

## 2. 术语与真源

- **Assignment**：课程内稳定的作业身份，保存课程归属、提交规则及当前/已发布版本指针。
- **Assignment Version**：不可变的作业快照，包含名称、Tiptap JSON 正文和媒体引用。
- **Submission**：学员针对具体 Assignment Version 的一次不可变提交。
- **Submission Review**：针对具体 Submission 的一次不可变批改。
- **Media Asset**：对象存储资源的数据库记录，保存类型、对象 Key、原文件名、MIME、大小、上传者、所有者、状态和生命周期信息。
- **Upload Session**：一次受权限和业务范围约束的直传会话，不等同于正式媒体引用。
- **Pending Review**：每位学员对每份作业的最新 Submission，且不存在有效 Review 的派生状态。

冻结关系：

```text
Course 1:N Assignment
Lesson M:N Assignment
Assignment 1:N Assignment Version
Assignment Version 1:N Submission
Assignment Version N:M Media Asset
Submission N:M Media Asset
Submission 1:N Submission Review
Course N:M Teacher through course_teacher
```

`assignment_id` 是稳定作业身份；`assignment_version_id` 是学员提交时看到的题目版本。原作业链接中的 version ID 明确指 `assignment_version.id`，不指 COS VersionId。

Assignment 与 Lesson 必须属于同一 Course，禁止跨课程绑定。同一 Assignment 绑定多个 Lesson 时共享同一套提交历史；若业务要求每个 Lesson 分别提交，必须创建不同 Assignment。

## 3. 作业版本与发布

```text
创建 -> Version 1 成为 current -> Assignment 仍为草稿
保存 -> 创建不可变 Version N -> current 指向 Version N
发布 -> published 指向 current
再次保存 -> 创建 Version N+1 -> published 保持不变
再次发布 -> published 切换到新的 current
恢复历史 -> 复制历史内容为新 Version -> 不覆盖旧版本
```

- 名称、正文和正文媒体位置属于 Assignment Version。
- `assignment_version.content_doc` 是作业正文唯一真源。
- `assignment.content_html/content_text` 只允许作为旧消费者兼容投影。
- 保存草稿不影响学员当前可见版本。
- 发布时必须校验正文、媒体、课程权限、有效小节绑定和乐观锁版本。
- 两位教师并发保存时必须使用 expected current version；冲突返回稳定 `409`，禁止静默覆盖。
- 历史 Assignment Version 及其媒体引用不可变。
- 学员 Submission 必须保存 `assignment_version_id`；教师后续修改或发布新版本不得改变历史提交对应的原作业。
- `available_from` 和 `due_at` 可空；为空分别表示发布后立即开放和无截止时间。
- 截止后仍允许提交，但创建 Submission 时固定记录 `is_late = true`。
- `max_attempts = NULL` 表示不限次数；只有成功创建 Submission 才消耗一次提交次数。
- 修改名称、正文或正文媒体生成新 Version；修改 Lesson 绑定、开放时间、截止时间和提交次数不生成内容 Version。
- V1 不做定时发布、审批流、可视化版本 Diff 或独立撤回发布。

## 4. 独立编辑路由与页面行为

- 作业列表只负责展示、筛选和操作入口，不再承载创建或编辑表单。
- 新建和编辑进入符合当前 TanStack Router 文件路由约定的独立完整页面。
- 目标语义为：

```text
/admin/courses/:courseId/assignments/new
/admin/courses/:courseId/assignments/:assignmentId/edit
```

最终文件命名必须服从项目现有 file route 约定，不建立第二套路由体系。

- 编辑页必须使用完整可用页面空间。
- 浏览器返回、取消和保存成功都返回所属课程的作业列表。
- 页面存在未保存正文、表格、媒体引用或表单字段时，站内导航和浏览器离开必须提醒。
- 上传进行中时不得提交或离开而不提示。
- 保存失败必须保留全部本地编辑内容和已完成上传引用。
- 列表现有版本历史、发布、绑定小节和删除能力继续保留。
- 保存与发布不得合并成不可撤销的隐式操作；保存草稿和发布是两个明确命令。

## 5. Tiptap 基础与场景化工具栏

继续使用当前 Tiptap 3.25.0 和 `AssignmentDocEditor` 的 JSON 编辑基础，不替换编辑器内核，不建立第二套高度相似的编辑器。

扩展选择冻结为：

- 文本、标题、marks、列表、引用、链接和撤销重做继续使用 StarterKit。
- 表格使用与 Tiptap 3.25.0 兼容的官方免费 Table 扩展及 TableRow、TableHeader、TableCell。
- 图片基于现有官方免费 Image 扩展进行资产节点扩展，但不把 `src` 作为持久化真源。
- 视频使用自定义 `assetVideo` Node 和 React NodeView，不使用只支持外部平台嵌入的 YouTube Node。
- PDF和普通附件使用自定义 `assetFile` Node 和 React NodeView。
- 粘贴和拖放可使用官方免费 FileHandler 或等价的本地 handler；它只负责接收文件，不负责绕过业务上传服务。
- 本规格不依赖 Tiptap 付费扩展。

共享编辑器场景：

```ts
type AssignmentEditorScene =
  | 'publisher'
  | 'learner-submission'
  | 'review-feedback';
```

发布端和学员提交端均支持：

- 普通文本和 1 至 6 级标题。
- 粗体、斜体、删除线。
- 有序列表、无序列表、引用。
- HTTPS 链接。
- 表格插入、删除、增加行列、删除行列、表头、合并和拆分单元格。
- 图片、视频、PDF和普通附件节点。
- 撤销和重做。
- 内容回显。
- 粘贴和拖放的安全处理。
- 上传进度、取消、失败和重试状态。

Review 反馈继续使用受限工具栏，不开放媒体节点。三个场景都不允许直接编辑 HTML。

场景差异只允许通过明确配置控制功能、上传策略、占位文字和只读状态；不得复制两套编辑器实现。

- 新建作业页和编辑作业页复用同一个编辑器。新建页在第一次媒体操作前先创建草稿，拿到真实 `assignment_id` 后才允许图片、视频或附件上传；不得构造空作业 ID 的媒体请求。
- 本地图片粘贴、选择和拖放都进入同一业务上传链路。拖放在表格内时，编辑器按指针坐标恢复目标单元格，并把媒体作为块节点插入该单元格内部。

## 6. Tiptap 文档与媒体节点

正文继续保存 Tiptap JSON。表格使用官方免费 Table 扩展的标准节点：

```text
table
  tableRow
    tableHeader
    tableCell
```

媒体使用自定义资产节点：

```json
{
  "type": "assetImage",
  "attrs": {
    "assetId": "media-asset-id",
    "alt": "示意图",
    "caption": "图 1",
    "align": "center",
    "width": 720
  }
}
```

```json
{
  "type": "assetVideo",
  "attrs": {
    "assetId": "media-asset-id",
    "caption": "操作演示"
  }
}
```

```json
{
  "type": "assetFile",
  "attrs": {
    "assetId": "media-asset-id",
    "label": "实验数据.pdf",
    "displayMode": "pdf"
  }
}
```

图片行（`assignment-media-lifecycle-fix-v1.md` §4.4 引入）：

```json
{
  "type": "assetImageRow",
  "attrs": { "align": "center" },
  "content": [
    {
      "type": "assetImage",
      "attrs": { "assetId": "media-asset-id", "width": 360 }
    }
  ]
}
```

冻结规则：

- 媒体必须出现在正文具体位置。
- 节点只保存稳定 `assetId` 和版本内展示属性。
- 节点禁止保存 Base64、永久 URL、临时签名 URL、COS Secret、Bucket 或可伪造对象 Key。
- MIME、文件大小、原文件名、对象 Key、所有者和资产状态以 `media_asset` 为真源。
- `caption`、`alt`、`align`、`width` 和附件显示标签属于内容版本，可保存在 JSON。
- 外部图片 URL、外部视频 URL、iframe 和任意 HTML 节点禁止进入文档。
- 复制已有媒体节点只复制 `assetId` 引用，不复制 COS 对象。
- `assetImageRow` 是块级图片行容器：仅包含 1–4 个 `assetImage`，attrs 仅 `align`（left/center/right），不允许空行或其他节点；允许出现在 `doc`/`tableCell`/`listItem`（不含 `blockquote`）。服务端与客户端白名单同步（`DOC_NODE_TYPES` / `ALLOWED_CHILDREN` / `sanitizeEditorDoc`），文档 schema 版本 bump 到 2，v1 文档仍可读取。
- 粘贴本地文件可以进入上传流程；粘贴任意远程媒体 URL 不得绕过上传和权限校验。
- 编辑器内的图片使用浏览器临时对象 URL 预览；视频使用浏览器加载到的首帧作为临时导览，点击视频打开当前本地对象 URL 或短期 `inline` URL。对象 URL、视频首帧和 `poster` 均不写入 Tiptap JSON、数据库、日志或错误上报。
- 服务端必须验证节点、mark、attrs、文档大小、嵌套深度、表格结构和链接协议。

保存时服务端遍历规范化后的 `content_doc`，按首次出现顺序提取并去重 `assetId`。客户端提交的附件列表不是安全真源；服务端提取结果才决定版本或 Submission 的资产绑定。

表格布局（2026-08-13 修订，随表格 MVP 落地）：

- 编辑与渲染统一 `table-layout: fixed`、宽 100%；列宽由 `colwidth` 持久化（编辑器列拖拽写入，服务端 sanitizer 已保留 `colwidth`）。
- 单元格内容自动换行；视频/图片在单元格内 `max-width:100%` 等比缩放，不撑列。
- 行高随内容自动。节点结构仍为官方 Table 扩展的 `table/tableRow/tableHeader/tableCell`，不新增节点类型；显式表宽 attr（px/%）为后续评审项，不在本批。

## 7. 发布端与学员端复用边界

客户端共享：

- Tiptap 扩展集合。
- 表格和媒体节点定义。
- React NodeView。
- 场景化工具栏。
- 文档遍历、视频数量和大小的即时提示。
- 上传状态、取消、重试和未完成上传阻止提交。
- 只读正文渲染组件。

服务端共享：

- 文档 schema 和白名单验证。
- 正文资产引用提取。
- MIME、扩展名、大小、数量和状态策略。
- COS Key 生成。
- 视频直传授权、确认和取消服务。
- 非视频文件的 Node 流式上传服务。
- 资产引用检查、签名 URL 和清理策略。

管理端和学员端使用各自的薄路由执行身份与业务权限校验，再调用共享服务。不得复制两套上传校验、COS 凭据签发或文档验证代码。

## 8. 媒体资产与对象 Key

继续复用 `media_asset` 作为媒体资产真源，不建立复杂的通用媒体中心。实现可按最小需要扩展现有上传请求模型或新增直接上传会话模型，但不得把上传瞬时状态塞入 Tiptap 文档。

`media_asset` 至少表达：

```text
id
kind: image | video | attachment
bucket_class
source_key
original_name
mime_type
size_bytes
created_by
owner_user_id
status: processing | ready | failed
pending_expires_at
deleted_at
created_at / updated_at
```

作业媒体进入私有业务 COS Bucket。Key 必须由服务端生成并绑定上传者和资产 ID，客户端不能自选完整 Key。建议语义：

```text
assignment-media/{actorId}/{assetId}/original.{ext}
```

具体前缀可在实现时与既有确定性 Key policy 合并，但必须满足：不可覆盖、不可目录穿越、不可跨用户伪造、可按资产定位和清理。

## 9. 非视频上传

图片、PDF和普通附件继续通过 Node 服务流式上传，不要求浏览器直传 COS。

允许类型：

- JPG / JPEG
- PNG
- GIF
- WebP
- PDF
- DOCX
- XLSX
- PPTX
- TXT
- CSV

明确禁止 ZIP、RAR 及其他压缩包。

每个后台 Assignment Version 或每次学员 Submission：

- 图片、PDF和普通附件合计最多 5 个。
- 非视频文件合计最多 50MB。
- 任一非视频单文件不得超过 50MB。

Node 上传必须：

- 流式处理，不完整读入内存。
- 校验扩展名、声明 MIME、真实文件类型和大小。
- 执行现有恶意文件扫描策略。
- 由服务端决定 Bucket 和 Key。
- 上传失败时清理临时文件和已写入但未建档对象。
- 返回 `assetId`，不返回永久私有 URL。

## 10. 视频 COS 分片直传

视频仅允许 MP4 和 WebM，不接受 MOV、AVI、MKV、ZIP 或其他格式。

每个后台 Assignment Version 或每次学员 Submission：

- 最多引用 5 个视频。
- 单个视频最大 500MB。
- 全部视频合计最大 500MB。

编辑中的草稿同步执行相同限制。历史内容即使因旧数据超过新限制，也允许只读访问；再次保存必须满足当前限制。

视频流量不得经过 Node 服务，不得写入 Node 项目目录或临时目录。冻结流程：

```text
1. 客户端请求视频上传授权。
2. 服务端校验登录、业务权限、文件名、扩展名、MIME、声明大小和业务归属。
3. 服务端创建受限上传会话、预留资产 ID，并生成确定性 COS Key。
4. 服务端签发短期、最小权限临时凭据；不得暴露永久 SecretId/SecretKey。
5. 浏览器使用腾讯 COS 官方 SDK 分片直传并展示进度。
6. SDK 按需刷新临时凭据，避免 500MB 慢速上传因固定凭据过期失败。
7. 上传完成后客户端向业务服务确认。
8. 服务端对预期 Key 执行 HEAD，核对对象存在、大小和 Content-Type。
9. 服务端把资产置为 ready；保存内容时再校验引用和累计限制。
10. 失败或取消时终止可识别的分片上传，并让清理任务处理残留会话和孤立对象。
```

500MB 和 5 个视频限制必须同时在以下位置执行：

- 前端选择文件和编辑器插入。
- 上传授权接口。
- 上传会话或额度预留。
- COS 上传完成确认。
- Assignment Version 保存或 Submission 创建。

COS 临时授权不能被当作最终大小校验。完成确认和业务保存必须重新校验。

建议默认分片为 8MB 或 16MB、并发数为 3；最终值以 COS SDK 联调和网络验证为准，不作为业务契约。

## 11. 发布端视频来源

发布端同时支持：

1. 选择管理面板中已有且 `ready` 的视频资产。
2. 在作业编辑器内把 MP4/WebM 直接分片上传至 COS。

选择已有资产不复制对象，只建立当前 Assignment Version 引用。编辑器内新上传的视频不进入现有 Node 中转和转码队列。

学员端只能上传本人本次作业使用的视频，不能枚举或选择管理媒体库资产。

## 12. 学员提交

- 学员提交端复用发布端的 Tiptap 基础编辑器及表格、图片、视频和附件节点。
- Submission 正文目标真源为 Tiptap `content_doc`，并记录文档 schema version。
- 现有 `content_html` 在迁移期间保留为服务端生成的兼容投影，不接受客户端 HTML 作为最终安全真源。
- 学员提交必须携带其加载的 `assignment_version_id`；发布版本变化时返回 `409 ASSIGNMENT_VERSION_CHANGED`，客户端保留未提交内容和已完成上传。
- 视频或非视频上传仍在进行、失败未处理或资产未确认时禁止提交。
- Submission 不可编辑、撤回或删除。
- 本批不改变提交后的修改规则；再次提交继续创建递增 `attempt_no` 的不可变 Submission，并受 `max_attempts` 限制。
- 创建 Submission 时必须在同一数据库事务中校验正文、资产所有者、业务范围、状态、重复引用、数量和累计大小，并写入全部资产绑定。

## 13. 视频播放与下载

本批不接入视频转码、HLS 生成、封面提取或时长提取。作业视频直接使用原始 MP4/WebM 对象。

- 编辑回显提供图片和视频预览；视频只停在首帧，点击后打开当前短期 `inline` URL。
- 学员只读正文和后台批改页的视频显示首帧预览，不在正文表格内直接播放；点击首帧打开短期 `inline` URL，另提供独立下载入口。
- 需要直接播放时使用原生 `<video controls playsInline preload="metadata">`，不把播放地址或封面写入业务文档。
- 用户触发播放或资源进入需要加载的状态时，客户端请求短期 `inline` 签名 URL。
- 下载按钮单独请求带下载语义的短期签名 URL。
- 临时 URL 不写入数据库、Tiptap JSON、日志或错误上报。
- URL 过期、403或加载失败时允许重新授权。
- 浏览器因编码不兼容而无法播放时显示明确错误，并保留下载入口。
- 不保证所有 MP4 内部编码都可被所有浏览器播放；无转码条件下，下载是兼容性兜底。

已有管理媒体库 HLS 资产可以继续使用既有播放授权；渲染层根据资产实际形态选择 HLS 或原始文件播放，Tiptap 节点不保存播放类型。

## 14. 媒体删除与清理

- 上传进行中取消时，客户端停止上传；系统终止可识别的未完成分片。
- 上传完成但从未保存到草稿、Assignment Version 或 Submission 的资产按 pending TTL 清理。
- 已被任一草稿版本、发布版本、历史版本或 Submission 引用的资产不得删除。
- 从当前编辑器移除节点只影响下一次保存产生的新版本，不删除历史版本资产。
- 引用草稿同样构成正式引用，不允许因尚未发布而删除媒体。
- 管理后台删除被引用资产必须返回稳定 `409 RESOURCE_IN_USE`。
- 作业域删除（`DELETE /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId` 与 `DELETE /api/me/assignments/:assignmentId/media/:assetId`，`assignment-media-lifecycle-fix-v1.md` §4.1）：只允许删除未被任何版本/提交引用的未绑定资产（`image/video/attachment`）；事务内**先锁 `media_asset` 行**再完成作用域/归属/active job/引用检查与软删，幂等，软删后配额即时释放；作业软删后端点仍可用（assignment 查询不带 `deletedAt` 过滤）。
- 管理端作业域取消处理中视频使用 `POST /api/admin/courses/:courseId/assignments/:assignmentId/media/:assetId/cancel-processing`（`assignments.write`，与学员端对称），不依赖媒体库 `media.write` 端点。
- 删除作业（`softDeleteAssignment`）在同事务级联 hard delete“无提交历史版本”的 `assignment_version_attachment` 行（审计 `releasedMediaCount`）；有提交历史的版本保留附件行，学员历史题目图片保持可用，提交引用媒体仍不可删除。
- 数据库先做引用检查和软删除；对象存储删除使用可重试清理，不假装与数据库处于同一事务。
- COS 必须配置未完成分片生命周期规则；应用清理任务负责过期上传会话和已完成但未绑定的孤立对象。
- 清理必须幂等、可重试并产生可观测失败，不得静默泄漏对象。

## 15. 批改页媒体与原作业版本

批改页按正文节点位置渲染内容，并提供独立媒体汇总：

- 图片：缩略图网格，点击查看大图。
- 视频：内嵌播放器和下载入口；播放失败保留下载。
- PDF：查看或下载入口。
- 其他附件：文件名、大小和下载入口。
- 多个文件：保持正文顺序或首次引用顺序。
- 加载失败：显示明确错误和重试操作。

媒体必须通过对象级授权 URL 访问，不得直接暴露私有对象地址。

批改详情增加“查看原作业”入口：

- 在新标签页打开只读页面。
- 使用 Submission 上的 `assignment_version_id`。
- 展示该版本的正文、表格、图片、视频和附件。
- 教师后来修改 Assignment 不得改变该页面。
- Admin 可查看全部；Teacher 仅可查看当前仍属于其 `course_teacher` 范围的课程。
- Learner 不得进入管理端原作业版本页面。

不使用 COS VersionId 还原作业业务版本。

Review 规则继续保持：

- `grade` 是 0 至 100 的必填整数，反馈是必填非空的受限 Tiptap JSON。
- Review 只追加，不更新或硬删除；重新批改创建新 Review。
- 最新有效 Review 是当前结果。
- 撤回通过 `invalidated_at/by/reason` 表达，原因必填。
- Admin 可以撤回任意有权课程的 Review；Teacher 只能在当前课程范围内按既有规则撤回。
- 撤回当前 Review 后，上一个有效 Review 恢复为当前结果。
- 管理端显示失效 Review；学员端不显示失效 Review。

## 16. 待批改入口与统一队列

- Dashboard 待批改卡片整张可点击并支持键盘操作。
- 点击进入 `/admin/grading?status=pending` 语义的统一待批改列表。
- 列表默认展示当前用户有权课程中的全部待批改 Submission，不要求先选择课程和 Assignment。
- 有待批改内容时显示克制但明确的警告视觉和文字；数量为 0 时使用正常状态。
- 状态不能只依赖颜色表达。
- 卡片数量和统一列表必须复用同一派生条件，禁止两套统计口径。

Pending Review 冻结定义：

```text
同一 learner + assignment 的最新 Submission
AND 不存在 invalidated_at IS NULL 的有效 Submission Review
```

更早且未批改的 Submission 派生为 `superseded`，不新增提交状态字段、状态历史表或 grading queue 表。

统一队列默认待批改优先，再按提交时间升序；保留待批改、已批改、迟交和已替代筛选。

## 17. 权限矩阵

| 能力                 | Admin | Teacher                           | Learner            |
| -------------------- | ----- | --------------------------------- | ------------------ |
| 查看全部课程作业     | 是    | 否                                | 否                 |
| 查看负责课程作业     | 是    | `course_teacher` 范围             | 已发布且有学习资格 |
| 创建、编辑、发布作业 | 是    | `course_teacher` 范围且具备权限码 | 否                 |
| 选择管理媒体库资产   | 是    | 有权资产和课程范围                | 否                 |
| 上传作业媒体         | 是    | `course_teacher` 范围             | 本人可提交的作业   |
| 查看待批改数量和列表 | 全部  | `course_teacher` 范围             | 否                 |
| 查看提交详情         | 全部  | `course_teacher` 范围             | 仅本人历史提交     |
| 提交批改             | 全部  | `course_teacher` 范围且具备权限码 | 否                 |
| 查看原作业版本管理页 | 全部  | `course_teacher` 范围             | 否                 |
| 下载提交媒体         | 全部  | `course_teacher` 范围             | 仅本人媒体         |

权限必须同时落实在：

- 后台导航和路由保护。
- Dashboard 待批改数量查询。
- 统一待批改列表接口。
- Assignment 详情、保存、发布和版本接口。
- 视频上传授权、确认和取消接口。
- 非视频上传接口。
- Submission 列表、详情和 Review 写接口。
- 原作业版本查看接口。
- 播放、预览和下载授权接口。

前端隐藏入口不构成安全控制。

## 18. 数据模型目标与迁移边界

保留并复用：

- `assignment`
- `assignment_version`
- `assignment_version_attachment`
- `lesson_assignment`
- `media_asset`
- `submission`
- `submission_attachment`
- `submission_review`
- `course_teacher`

目标变更至少包括：

- `submission` 增加 JSON `content_doc` 和 `document_schema_version`，采用 expand-and-contract。
- `assignment_version_attachment.type` 扩展为 image、video、pdf、attachment，或改为从 `media_asset` 派生；实现只能保留一个类型真源。
- 直接视频上传需要可审计、可过期、可确认的上传会话状态；优先扩展现有上传请求模型，只有语义无法清晰表达时才新增最小表。
- Submission 附件读取必须关联 `media_asset` 返回 MIME、类型和状态，不能只靠文件扩展名猜测。
- 媒体引用索引必须支持删除前引用检查和版本读取。

迁移必须：

- 先增加可空兼容字段和新约束能力。
- 为历史 Submission 将现有 `content_html` 转为受限 Tiptap JSON，无法无损转换时保存安全段落投影并保留原 HTML 兼容列。
- 保留历史 Assignment Version、Submission 和 Review。
- 不重写已有 `assignment_version_id`。
- 不删除仍被旧消费者读取的兼容字段。
- PostgreSQL、MySQL和SQLite schema 模板保持结构一致；生产以 PostgreSQL 为准。
- 使用 forward migration；生产回滚依赖上线前备份恢复和上一版本镜像，不编造不安全的 down migration。

## 19. 安全与服务端强制规则

- Cookie Session 和现有 RBAC/课程对象权限继续作为身份边界。
- COS 永久 SecretId、SecretKey 不得出现在客户端、响应、日志或错误信息。
- 临时凭据只允许指定 Bucket、指定服务端 Key 或严格前缀、必要上传动作和短有效期。
- 客户端不能通过修改 Key、assetId、MIME、大小或 owner 绑定他人资源。
- 保存内容前必须确认每个资产存在、ready、未删除、类型匹配并可被当前业务主体引用。
- 前端限制只是体验优化；服务端保存、确认和授权接口必须重复校验。
- 私有资源签名 URL 默认短期有效，过期通过重新授权续签。
- 文档渲染不得使用未清洗的 `dangerouslySetInnerHTML` 作为新内容路径。
- 表格和媒体 NodeView 的可编辑属性必须经过服务端白名单规范化。
- 上传、确认、取消、保存、发布、批改和媒体删除写入必要审计，但审计中不得复制文件内容或临时 URL。

## 20. 明确非目标

- 替换 Tiptap、引入第二套编辑器内核或复制两套作业编辑器。
- 通用媒体中心重构。
- 视频转码、多码率 HLS、封面生成、时长提取、DRM或内容审核服务。
- 外链视频、外链图片、任意 iframe、直接 HTML 编辑。
- Submission 原记录编辑、撤回或删除。
- Rubric、自动评分、批量批改、逐段批注、批改草稿。
- 新增 grading queue 表、submission status 表、assignment status history 表或事件总线。
- 课程解锁、AI 资讯、官网视觉、Logo、登录页和系统监控。
- 自动修改正式 COS CORS、生命周期或云权限配置；这些由部署负责人按本规格配置并验收。

## 21. 验收标准

1. 新建和编辑作业在独立完整页面完成，列表不再渲染编辑弹窗。
2. 发布端和学员端复用同一 Tiptap 基础组件，并都支持表格和正文内联图片、视频、PDF及普通附件。
3. 旧 Assignment Version 能正常回显；新版本继续以 JSON 为真源。
4. 媒体节点只保存 `assetId` 和展示属性，服务端从正文提取并校验全部引用。
5. 后台作业版本和学员每次提交的视频最多 5 个、单个不超过 500MB、合计不超过 500MB。
6. 图片、PDF和普通附件合计最多 5 个、总计不超过 50MB，且只接受冻结格式。
7. 视频通过腾讯 COS SDK 分片直传，Node 不接收视频字节或保存视频临时文件。
8. 上传显示进度，支持失败重试和取消；未完成上传阻止保存或提交。
9. 视频可使用短期 URL 原始内嵌播放和下载；播放失败时下载仍可用，不接入转码。
10. 草稿、发布版本、历史版本或 Submission 引用的媒体无法删除；孤立媒体和未完成分片可清理。
11. Submission 固定绑定提交时的 `assignment_version_id`；批改页新标签打开该只读原作业版本。
12. 图片、视频、PDF和普通附件在批改页按类型正确展示，私有资源无永久 URL 泄漏。
13. Dashboard 待批改卡片可点击、可键盘操作，并进入默认 pending 的统一跨课程队列。
14. Dashboard 数量和队列列表使用相同派生条件。
15. Admin 查看全部；Teacher 只访问 `course_teacher` 范围；Learner 无法访问批改管理入口。
16. 导航、数量、列表、详情、批改、版本查看和媒体授权均实施服务端权限校验。
17. 历史内容超过新限制时保持只读可访问；再次保存必须满足当前限制。
18. 迁移可在生产副本演练，代码、Schema、API和安全文档同步，相关测试、类型检查、构建及 `git diff --check` 通过。
