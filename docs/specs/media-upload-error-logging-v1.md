# 媒体上传失败错误日志规格 v1

> 状态：`FROZEN`（实现：`IMPLEMENTED`；2026-08-14 B1 实现完成：upload-failure-log helper + 4 个上传路由失败集中处理点接入 + 契约/行为测试；本地 format/typecheck/test/build 通过，生产验证待发布后复现）
>
> 背景：生产出现间歇性图片上传 400（今天 5 次），但应用不记录失败的错误码
> （`media_upload_request.response_json=null`、路由 catch 只返回 respErr 不打印日志），
> 线上无法定位具体 `MEDIA_*` 错误。本规格为最小改动：上传失败时把实际错误
> `code/message` 及非敏感上下文打印到容器 stdout（JSON），不改变任何业务行为。

## 1. 目标

- 让每次 Node 媒体上传失败（管理端/用户端/作业图片）都能在容器日志中看到**实际错误码**（如 `MEDIA_MIME_MISMATCH` / `MEDIA_SCAN_UNAVAILABLE` / `MEDIA_STORAGE_UNAVAILABLE` / `IMAGE_STORAGE_LIMIT` 等）；
- 零业务影响：不改校验、不改返回结构、不改数据；失败响应与现状完全一致；
- 脱敏：不打印请求体、token、cookie、完整密钥；只打印错误元数据与安全上下文。

## 2. 范围

### 2.1 REQUIRED

1. **集中打日志**：在以下 Node 上传路由的失败路径（`uploadErrorResponse` 或等价 catch 集中处理点），返回错误响应**之前**输出一条 JSON 日志：
   - `POST /api/admin/media-assets`（管理端媒体上传）
   - `POST /api/me/images`（用户端图片上传）
   - 作业图片/媒体 Node 上传入口（`/api/me/assignments/*/media/...` 与 `/api/admin/courses/*/assignments/*/media/...` 的图片 Node 上传；video 直传不含本日志——走 COS 会话，失败码已在 confirm 阶段体现）
   - 管理端作业图片上传（如有独立 Node 入口）一并覆盖。
2. **日志字段**（JSON，一行）：
   ```json
   {
     "event": "media.upload.failed",
     "code": "MEDIA_*",
     "message": "...",
     "endpointScope": "admin-media-assets|me-images|assignment",
     "filename": "...",
     "sizeBytes": 123,
     "actorId": "..."
   }
   ```
   - `message` 截断（如 500 字符）；`filename` 截断（如 200 字符）；
   - **不打印**：请求体、multipart 原始内容、cookie、authorization、任何密钥/令牌；`actorId` 为 UUID 可保留（非敏感，便于排查）。
3. **不影响响应**：日志在 `respErr` 返回前 `console.error`（或结构化 logger，以仓库现状为准）；失败响应、状态码、`media_upload_request` 落库行为**完全不变**。
4. 若同一请求存在多个失败点，只记录最终返回的那个错误（每个失败请求一行）。

### 2.2 非目标

- 不改 MIME 校验逻辑（「声明与真实类型不符时是否宽容」另行评估，不在本规格）；
- 不改前端类型推断、不改微信/渠道侧行为；
- 不做日志平台接入（Sentry/ELK），仅容器 stdout（沿用现状）；
- 不新增 env 键、不新增依赖。

## 3. 验收

- 契约/静态测试：
  - 上述上传路由的失败处理代码中存在对 `console.error`/结构化日志的调用，且包含 `code` 与 `message`；
  - 断言日志字段不含 `cookie`/`authorization`/请求体引用（脱敏静态检查）。
- 行为验证（本地）：
  - 构造一次 MIME 不匹配的上传 → 返回 400 且容器 stdout 出现 `"event":"media.upload.failed","code":"MEDIA_MIME_*"`；
  - 构造一次正常上传 → 无该日志（只记录失败）。
- 生产验证：发布后复现一次微信图片上传失败 → 容器日志出现具体 code；据此确认根因（预期 `MEDIA_MIME_MISMATCH`）。

## 4. 风险与边界

- 日志量：仅失败时输出，量极小；message/filename 截断防日志膨胀；
- 敏感信息：严格只输出清单字段，任何扩展字段需审查；
- 与 `media_upload_request.response_json=null` 现状共存：本日志只进 stdout，不改落库字段（如需落库错误码另行评估）。
- 已知边界：缺 `Idempotency-Key` 等 try 内提前 `return` 的客户端错误不经过 catch，不产生本日志；与「catch 集中处理点」范围一致。

## 5. 实施顺序

1. 在 `upload-service`/各路由失败集中处理点加日志（约 3-5 处，每处 1 行调用）；
2. 静态/契约测试；
3. 本地构建 → 中转部署（数据零影响，发布流程见 `docs/backend/DEPLOYMENT.md`）；
4. 发布后等待下一次失败复现，确认日志拿到 code。
