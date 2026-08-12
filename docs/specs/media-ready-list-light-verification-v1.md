# 媒体就绪列表轻量校验规格 v1

> 状态：`FROZEN`（实现：`IMPLEMENTED`；2026-08-12 冻结意图，阶段 1 实现完成并同步状态）
>
> 修订：2026-08-12 依据外部评审修订——P0-1 返回值描述、P1-1 时限约束、P1-2 assetId 归因、P1-3 回填集成测试、P2-1 回撤范围、P2-2 MEDIA.md 审计记录、P2-3 FORBIDDEN 措辞，均已并入对应章节。
>
> 涉及既有文档：本规格约束 `src/modules/media/management-service.ts` 中「就绪媒体列表/详情的 HLS 校验」行为。该行为此前未在任何 spec 中成文，本文档成为该行为的权威契约；`docs/backend/MEDIA.md` 关于「Worker 确认 source、manifest 和其引用的全部分片后才进入 ready」的描述（§2/§9）**保持不变**，本文档不修改 Worker/播放/发布路径。

## 1. 目标

解决生产环境「媒体资产选择器第 2 页加载不出来」：就绪媒体**列表与详情**读取时，不再对每个就绪视频做「逐个 HEAD 所有 HLS 分片」的全量校验，改为**轻量校验（读 manifest + HEAD 源文件 + HEAD manifest）**，且**单条视频校验遇非确定性错误时非致命**（不抛错、不降级、原样返回）。播放与发布路径保持严格全量校验不变。目标：正常/可快速失败场景下任意就绪列表页请求在客户端 30 秒超时内返回，单条资产故障不再拖垮整页。

## 2. 背景与根因（事实记录）

- 生产现象：`MediaAssetPicker`（案例「视频素材」、小节「视频资产」等）第 1 页正常，第 2 页持续加载约 30 秒后报「视频资产加载失败 / 请求未能完成，请稍后重试」；点「重试」必现。
- 直接原因链：
  1. 前端 `apiGet` 对非上传请求固定 30 秒超时（`src/lib/api-client.ts` `DEFAULT_TIMEOUT_MS = 30_000`），超时抛 `ApiError('TIMEOUT')`；`adminErrorMessage` 将超时统一映射为通用文案，用户看不到“超时”。
  2. 服务端 `GET /api/admin/media-assets?status=ready`（`listAdminMediaAssets`）通过 `loadVerifiedMediaAssetPage` 对当页每个就绪视频执行全量 HLS 校验（`readVerifiedHlsManifest` → `assertHlsObjectSet`：读 manifest + HEAD 源文件 + HEAD manifest + **逐个 HEAD 全部 TS 分片**，分片 8 个一批、资产 2 个并发）。
  3. 生产第 2 页（`pageSize=20`）含多条 1000-3000 秒长课程视频，分片总数大，校验耗时 >30s；实测同一请求服务端最终成功返回（`code:0`），仅慢于客户端超时。
- 附注：
  - 媒体资产页 `pageSize=10`，前 4 页恰好 <30s，第 5 页起会同样失败。
  - 「已选资产标题只显示 assetId」存在两半根因：① **打开选择器时**详情请求（`selectedAssetQuery`，`enabled: open && Boolean(value)`）全量校验超时 → 标题回退 assetId；② **选择器关闭时**本就从不请求详情（`enabled: open`），按钮直接回退显示 value（即 assetId）——这是既有前端行为，不在本方案范围。light 化只修复第①半。

## 3. 范围与边界

### 3.1 REQUIRED

- `src/modules/media/manifest.ts`：
  - `assertHlsObjectSet` / `readVerifiedHlsManifest` 新增可选参数 `verifySegments?: boolean`，**默认 `true`（现有行为完全不变）**。
  - **返回值语义按函数分别固定，两种模式一致**：`readVerifiedHlsManifest` 始终返回 **manifest 文本**（现有 `return manifest` 不变，`getSignedHlsManifest` 依赖该值做 `rewriteHlsManifest`）；`assertHlsObjectSet` 始终返回**解析出的分片名**（现有 `return segmentNames` 不变）。
  - `verifySegments === false` 时：仍执行 `assertHlsKeys`、读取 manifest 文本、解析分片名（保留 `MEDIA_MANIFEST_INVALID` 语义）、HEAD 源文件、HEAD manifest；**跳过逐分片 HEAD 循环**。
- `src/modules/media/management-service.ts`：
  - 抽取 `persistReadyVideoFailure(asset, code, message, transaction?)` 内部 helper：复用现有 strict 路径的降级事务（锁行、校验 `manifestKey` 未变、置 `failed`、清 `manifestKey`、写失败 `mediaJob`，幂等），strict 与 light 共用，行为与现状一致。
  - 新增 `reconcileReadyVideoAssetForList(asset, objectStore?, transaction?)`：
    - 前置守卫与 `reconcileReadyVideoAsset` 相同（`kind=video`、`status=ready`、`bucketClass=private-business`、`sourceKey` 非 `assignment-media/` 前缀）；
    - 调用 `readVerifiedHlsManifest({ assetId, sourceKey, manifestKey, objectStore, verifySegments: false })`；
    - 确定性失败（`HLS_READINESS_FAILURE_CODES`：`MEDIA_HLS_OBJECT_MISSING` / `MEDIA_HLS_SOURCE_KEY_INVALID` / `MEDIA_HLS_MANIFEST_KEY_INVALID` / `MEDIA_MANIFEST_INVALID`）→ `persistReadyVideoFailure` 降级 `failed`（与 strict 相同）；
    - **其它任何错误（非 `HLS_READINESS_FAILURE_CODES`，含 `MEDIA_STORAGE_UNAVAILABLE`、`COS_UPLOAD_FORBIDDEN`、TimeoutError、网络错误等）→ 不抛、不降级，原样返回资产（保持 `ready`）**。注：`COS_UPLOAD_FORBIDDEN` 属持久性配置错误而非瞬时错误，但它在 strict 语义下本就不属于降级码，light 下保持同一分类（不落 DB，播放时报错兜底）。
  - `listAdminMediaAssets`：`loadVerifiedMediaAssetPage` 调用传入 `reconcile: reconcileReadyVideoAssetForList`。
  - `getAdminMediaAsset`（详情）：改用 `reconcileReadyVideoAssetForList(asset, undefined, tx)`（修复“打开选择器时”详情超时导致标题回退 assetId 的问题）。
  - `reconcileReadyVideoAsset`（strict）保持不变，继续供 `playback-service`（`assertAssetStorageReady` / `reconcileMissingPlaybackAsset`）与 `courses/content-service`（发布前 `reconcileCourseReadyVideoAssets`）使用。
  - `MEDIA_ASSET_VERIFY_CONCURRENCY = 2`、`loadVerifiedMediaAssetPage` 回填循环语义保持不变。
- 客户端：`apiGet` 30 秒超时**不变**；不加任何前端翻页体验改动（见 §3.2）。

### 3.2 非目标（DECIDED）

- **不做前端翻页「保留上一页数据」体验**：不加 `placeholderData: keepPreviousData`、加载条等任何前端改动。
- **不修“选择器关闭时按钮显示 assetId”的既有前端行为**（`enabled: open` 语义不变）。
- 不整体移除列表校验（不做“列表只读 DB”方案）。
- 不引入后台异步校验、结果缓存或定时任务。
- **不修改 R2/COS 层的单请求超时与重试**（`R2_REQUEST_TIMEOUT_MS` / `R2_MAX_ATTEMPTS` 等），**不引入页面级 deadline**。
- 不修改 `assertHlsObjectSet` / `readVerifiedHlsManifest` 默认（全量）行为；播放、发布、Worker、上传、删除、取消处理等其它媒体流程全部不变。
- 不处理「分片缺失但源/manifest 存在」的列表主动标记：该场景由播放路径严格校验报错兜底，不在列表层处理。
- 不扩大或缩小视频/图片/附件格式白名单、配额与错误语义。

## 4. 行为契约

- **就绪列表请求时限（目标，非硬保证）**：正常/可快速失败场景下 `GET /api/admin/media-assets?status=ready`（任意 `page` / `pageSize`）应在客户端 30 秒超时内返回；轻量校验后单页网络操作由 `O(分片总数)` 降为 `O(视频数 × 3)`（1 次 manifest GET + 2 次 HEAD）。**存储持续无响应时最坏仍可能超过 30s**（R2 单次操作预算 30s × 最多 3 次尝试 + 退避，最坏单操作约 92s），此时由客户端 30s 超时兜底：页面报通用错误，服务端不写 DB、资产不降级。
- **单条非致命**：任一视频校验遇非确定性错误（含瞬时存储/网络错误、`COS_UPLOAD_FORBIDDEN` 等），该视频原样保持 `ready` 返回，整页不报错；错误不写入 DB（不产生失败任务/告警噪音）。
- **确定性降级不变**：源文件/manifest 缺失、Key/Manifest 非法、manifest 解析失败 → 仍走 `persistReadyVideoFailure` 降级 `failed` 并写失败 `mediaJob`（幂等语义与 strict 一致）。
- **播放/发布兜底不变**：播放令牌（`getSignedHlsManifest`）与发布前校验仍做全量分片校验；对象确实缺失时在播放/发布时明确报错。
- **详情轻量化**：`GET /api/admin/media-assets/{id}` 采用同一 light 语义（轻量校验 + 非致命），打开选择器时已选资产标题不再因全量校验超时回退 assetId。

## 5. 数据与接口（权威位置）

- `src/modules/media/manifest.ts`：`assertHlsObjectSet`、`readVerifiedHlsManifest`（新增 `verifySegments?: boolean`，默认 `true`；返回值语义不变，见 §3.1）。
- `src/modules/media/management-service.ts`：`reconcileReadyVideoAsset`（strict，不变）、`reconcileReadyVideoAssetForList`（新增）、`persistReadyVideoFailure`（新增内部 helper）、`listAdminMediaAssets`、`getAdminMediaAsset`。
- `src/lib/api-client.ts`：`DEFAULT_TIMEOUT_MS = 30_000`（不变，作为就绪列表请求时限的外部兜底）。
- 公开接口：`GET /api/admin/media-assets`（`status=ready`）与 `GET /api/admin/media-assets/{id}` 的响应结构不变；错误码语义不变（轻量校验后不再因单条非确定性错误产生整页失败）。

## 6. 验收

- **契约测试**：
  - `tests/backend/media-management-api-contract.test.mjs`：`listAdminMediaAssets` 体内出现 `reconcileReadyVideoAssetForList`；`getAdminMediaAsset` 体内出现 `reconcileReadyVideoAssetForList`（替换原 `reconcileReadyVideoAsset(asset, undefined, tx)` 断言）。
  - `tests/backend/media-hls-readiness.test.mjs`：
    - `verifySegments: false` 时 `headObject` 只收到 source/manifest 的 key，不收到任何分片 key；
    - `readVerifiedHlsManifest` 在 `verifySegments: false` 下仍返回 manifest 文本；`assertHlsObjectSet` 在 `verifySegments: false` 下仍返回解析出的分片名；
    - `reconcileReadyVideoAssetForList`：非确定性错误（如 `MEDIA_STORAGE_UNAVAILABLE`）不抛、原样返回资产；`MEDIA_HLS_OBJECT_MISSING` 仍降级 `failed`；
    - **回填 + light 集成用例**：`loadVerifiedMediaAssetPage({ readyOnly: true, reconcile: reconcileReadyVideoAssetForList, ... })`——① 非确定性错误 → `loadPage` 只调用一次、**不触发重查页**、降级事务不被调用（无 DB 写入）；② 确定性失败 → 仍触发回填重查页；
    - 既有 strict 相关测试全部保持通过（`reconcileReadyVideoAsset`、`assertHlsObjectSet` 默认全量、R2 超时传播等）。
- **必须保持不动（实现后仍绿）**：`media-hls-readiness.test.mjs` 既有 strict 用例、`media-edge-worker-crash.test.mjs`（strict reconcile 调用点）、`media-r2-resilience.test.mjs`（R2 层，不经 reconcile）、`course-media-playback-behavior.test.mjs` / `media-playback-api-contract.test.mjs` / `course-content-contract.test.mjs`（strict 播放/发布路径）。
- **门禁**：`pnpm test:backend`（静态契约测试所在套件）与 `pnpm check`（format + typecheck + test）全绿；最终 `pnpm verify`。
- **生产人工验收（部署后）**：选择器第 2 页（及第 3 页）在 30 秒内加载成功；媒体资产页第 5 页及以上可加载；**打开选择器后**已选资产标题正常显示（不再因详情超时回退 assetId）。注：选择器**关闭状态下**按钮显示 assetId 属既有前端行为（`enabled: open`），不在本方案验收范围。

## 7. 实施流程

- **阶段 0：冻结本规格（本 commit）**。只新增规格文档，不改代码。
- **阶段 1：实现（含文档同步）**
  - `manifest.ts`：`verifySegments` 参数（默认 `true`，`false` 跳过逐分片 HEAD；返回值语义不变）。
  - `management-service.ts`：抽取 `persistReadyVideoFailure`；新增 `reconcileReadyVideoAssetForList`；`listAdminMediaAssets` / `getAdminMediaAsset` 接线。
  - 契约测试更新 + 新增（见 §6，含回填集成用例）。
  - 文档同步：本 spec 状态由 `PLANNED` 更新为 `IMPLEMENTED`；`docs/backend/MEDIA.md` **已审计 L118**——「管理列表只复核当前分页中的对象，发现损坏资产时降级并重读同一页……详情、预览、播放和课程发布在使用资产前复核对象并持久化失败状态」与 light 语义不矛盾（未声称分片级校验），故不改；实现时可在 L118 该句补一行指向本 spec（一行成本，避免后续读者误判“详情仍全量校验”，非阻塞）。
  - 门禁：`pnpm test:backend` + `pnpm check`。
- **阶段 2：验收与部署**：生产部署后执行 §6 生产人工验收，spec 状态更新为 `VERIFIED`。

## 8. 风险与回撤

- **风险 1**：列表/详情不再逐分片校验后，「分片缺失但源/manifest 仍在」的资产在列表中仍显示就绪，播放时才报错。该场景概率低且播放兜底明确，判定可接受（否则为修复列表可用性而做的全量校验成本不可接受）。
- **风险 2**：`COS_UPLOAD_FORBIDDEN`（权限/签名配置错误）在 light 语义下同样非致命（不降级、不落 DB），资产保持就绪直到播放时报错——与 strict 现有分类一致（该码本就不在 `HLS_READINESS_FAILURE_CODES`），属持久性配置错误而非瞬时错误，文档措辞不将其归为“瞬时”。
- **风险 3**：存储持续无响应时，就绪列表请求最坏仍可能超过客户端 30s 超时（页面报通用错误，服务端不写 DB）。本方案不引入 R2 层改动或页面级 deadline，如后续要求“必须 ≤30s”，需另过变更门禁引入页面级 deadline。
- **回撤**：改动集中在 `src/modules/media/manifest.ts`、`src/modules/media/management-service.ts` 与测试文件（`tests/backend/media-management-api-contract.test.mjs`、`tests/backend/media-hls-readiness.test.mjs`；如实现时新增独立 light 集成测试文件，则回撤范围同步包含该文件）。回撤即还原这些文件的变更。不动数据库、不动部署配置、不动其它媒体流程。
