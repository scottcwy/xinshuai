# 媒体文件名乱码修复与管理端内嵌预览 v1

> 状态：`FROZEN`（实现：`IMPLEMENTED`；2026-08-14 冻结意图，方案已与业务方确认：只修乱码历史数据、只加最小内嵌预览、不碰其他生产数据、不影响其他 SPC；2026-08-14 按外部审核修订：§1 示例改为字节精确转义、§3 补全乱码载体枚举、§4.2 强制原生 SQL 并补 apply 软删条件、新增已接受风险声明；2026-08-14 按外部审核修订：§3/§4.2/§6 修正 `updated_at` 保证作用域——mysql 的 `media_asset.updated_at` 为 `.onUpdateNow()`（DDL `ON UPDATE CURRENT_TIMESTAMP`），原生 UPDATE 会自动改写，保证仅适用于 postgres/sqlite；2026-08-14 实现完成：`decodeMultipartFilename`、原生 SQL 修复脚本、管理端两处内嵌预览与三项测试落地，状态同步为 IMPLEMENTED）

## 1. 背景与事实（2026-08-14 生产实测）

- 媒体库（`/admin/media`）中中文文件名显示为乱码：UTF-8 字节被按 latin1 解码后落库。根因：`src/modules/media/multipart.ts` 的 `parseHeaders()` 用 `raw.toString('latin1')` 解析 multipart 头，浏览器以 UTF-8 发送文件名，中文被解成乱码并写入 `mediaAsset.original_name`；部分资产（22:26 上传的截屏图）`title` 也被自动填充成同一乱码。
- **字节精确表示（测试/验收/脚本断言必须以此为准）**：
  - `截屏2026-08-13 21.03.05.png` 的乱码 = `\u00E6\u0088\u00AA\u00E5\u00B1\u008F2026-08-13 21.03.05.png`（对应 UTF-8 字节 `E6 88 AA E5 B1 8F`）
  - `中海油16：9横屏海报.png` 的乱码 = `\u00E4\u00B8\u00AD\u00E6\u00B5\u00B7\u00E6\u00B2\u00B916\u00EF\u00BC\u009A9\u00E6\u00A8\u00AA\u00E5\u00B1\u008F\u00E6\u00B5\u00B7\u00E6\u008A\u00A5.png`
  - `风过金陵横屏.png` 的乱码 = `\u00E9\u00A3\u008E\u00E8\u00BF\u0087\u00E9\u0087\u0091\u00E9\u0099\u00B5\u00E6\u00A8\u00AA\u00E5\u00B1\u008F.png`
  - `一方戏台16:9.png` 的乱码 = `\u00E4\u00B8\u0080\u00E6\u0096\u00B9\u00E6\u0088\u008F\u00E5\u008F\u00B016:9.png`
  - **注意**：人类可读的 `æªå±…` / `ä¸­æµ·æ²¹…` 是**丢掉了 C0 控制符（U+0080–U+009F）的有损表示**，直接按字面量执行 §4.1 四条件会 fatal 解码失败；任何测试、dry-run 清单、验收比对中的乱码串**必须用 `Buffer.from(中文, 'utf8').toString('latin1')` 程序化构造**，禁止抄写本段人类可读字面量。
- 已用线上真实字符码验证：上述乱码串（全部 code point ≤ 0xFF）经 `Buffer.from(s, 'latin1')` 还原字节后按 UTF-8 fatal 解码可无损恢复为原中文。
- 管理端媒体详情：后台媒体上传的图片 `publicUrl` 非空且外链可正常访问（实测 COS 200 + image/png）；但列表与详情弹窗无任何内嵌预览。学员/作业链路上传的图片 `bucketClass=private-business`，`publicUrl = null`，后台无法查看（业务方确认无需处理）。

## 2. 目标

1. 修复文件名乱码：新上传不再乱码（代码修复）；已有乱码历史数据按保守规则恢复（一次性数据修复，**只动乱码字段**）。
2. 管理端媒体库加最小内嵌预览：列表缩略图 + 详情弹窗缩略图，仅对 `publicUrl` 非空的图片。

## 3. 范围 / 边界

### 范围

- `src/modules/media/multipart.ts`：multipart 文件名 UTF-8 还原（单一实现，导出复用）。
- 一次性数据修复脚本 `scripts/fix-media-filename-encoding.ts`：只更新 `media_asset` 表中满足乱码判定条件的 `original_name` / `title` 两个字段。
- `src/routes/admin/media.tsx`（列表缩略图）与 `src/routes/admin/-media-detail-dialog.tsx`（详情缩略图）。
- 新增测试：multipart 中文文件名回归；恢复函数单元测试；管理端预览静态契约。

### 非目标（冻结边界，明确不做）

- **不修改任何其他生产数据**：脚本只 `UPDATE media_asset` 的 `original_name` / `title`（且仅限判定为乱码的行）；不更新 `updated_at`（postgres/sqlite 原生 SQL 不触发 Drizzle 钩子即保持不变；mysql 例外见 §4.2）、不改其他字段、不写审计日志、不动对象存储。
- **乱码载体的完整枚举与处理决定**（已核对 `media_asset` 除 `original_name`/`title` 外无其他文件名字段；`source_key` 为对象键不含文件名；审计 `afterJson` 不含文件名；`brand`/`portfolio_case`/`social_account`/`team_member` 只存 `media_asset.id` 引用）：
  - `media_upload_session.original_name`：学员/作业 multipart 上传同样写入乱码文件名（`src/modules/media/assignment-upload.ts` 写入 `mediaUploadSession`）。当前无任何 UI 读取（`serializeDirectUploadSession` 只服务视频 JSON 链路），属 dormant 数据。**本期不修**（业务方确认学员链路后台不可查；避免扩散）。
  - `media_upload_request.response_json`：历史管理端上传最终化时写入的幂等重放响应含乱码 `originalName`（`src/modules/media/upload-service.ts` 序列化 responseData），重放时原样返回、客户端不展示，属 dormant 数据。**本期不修**。
  - `submission_attachment.original_name` / `assignment_version_attachment` 等冗余副本：**本期不修**（同上理由）。
- 不修复学员/作业上传链路图片在后台的查看（私有图片 `publicUrl = null` 保持现状，无缩略图、无外链）。
- 不生成缩略图文件、不引入 COS 数据万象/图片处理服务、不新增依赖。
- 不添加"上传弹窗本地预览"。
- 不修改视频 COS 直传链路（文件名经 JSON UTF-8 传递，无乱码问题）。
- 不支持 RFC 5987 `filename*`（浏览器普通文件上传不发送，YAGNI）。
- 不新增审计事件类型；不改 `docs/backend/*` 权威文档（接口与数据模型不变，属缺陷修复）；不改任何其他 `docs/specs/*` 文件。
- 已有用户 diff 视为基线，本任务只新增上述文件，不顺手修改其他代码/文档。

### 已接受风险（启发式固有属性，显式声明）

- **理论误伤**：原文件名在 latin1 外观下恰好是另一段合法 UTF-8（如 `Ã©` 会被改写为 `é`）时会被恢复改写。概率极低（文件名字面即“latin1 外观的合法 UTF-8 序列”），判定为可接受；dry-run 清单会在 apply 前暴露全部待改行，人工可拦截。
- **保守漏网（可接受）**：正确中文与乱码混合的串（存在 >0xFF 字符，条件 1 不满足）不修；长度超 255 被截断、截断处切坏 UTF-8 序列的乱码不修。这些保持原样，不产生二次损坏。

## 4. REQUIRED

### 4.1 乱码代码修复（`src/modules/media/multipart.ts`）

- 新增导出函数 `decodeMultipartFilename(raw: string): string`，在 `parseContentDisposition()` 提取 `filename` 后调用（一处修复覆盖 `parseMultipartUpload` 全部调用方：后台媒体上传、学员作业上传、`me/images`）。
- 判定规则（满足全部才替换，否则返回原值）：
  1. `raw` 的所有 code point ≤ 0xFF；
  2. `Buffer.from(raw, 'latin1')` 还原原始字节；
  3. `new TextDecoder('utf-8', { fatal: true }).decode(bytes)` 解码成功（无 `U+FFFD`、无抛错）；
  4. 解码结果 ≠ `raw`（自动蕴含恢复出非 ASCII 字符）。
- ASCII 文件名（覆盖现有测试 `tests/backend/media-upload-runtime.test.mjs` 的 `cover.png` 等）不受影响，行为不变。
- `beforeFile` 与 `file.filename` 均使用解码后的值（在 `parseContentDisposition` 内统一修复）。

### 4.2 历史数据修复脚本（`scripts/fix-media-filename-encoding.ts`）

- 复用 `decodeMultipartFilename` 同一实现，保证与线上新上传行为一致。
- 执行方式（与现有脚本一致）：`tsx scripts/with-env.ts tsx scripts/fix-media-filename-encoding.ts --dry-run` / `--apply`。
- 查询条件（dry-run 与 apply **必须一致**）：`SELECT id, original_name, title FROM media_asset WHERE deleted_at IS NULL`（apply 的 `UPDATE` 同样带 `deleted_at IS NULL`，防止软删行被误写）。
- `--dry-run`（默认）：只读扫描，输出待修行的 `id / 字段 / before / after` 清单与统计，不写库。
- `--apply`：仅对判定为乱码的行执行更新；`title` 仅在本身满足乱码判定时更新，正常中文/ASCII 标题不动。
- **必须使用原生 SQL 更新**（如 `db().execute(sql\`UPDATE media_asset SET original_name = ${newName}, title = ${newTitle} WHERE id = ${id} AND deleted_at IS NULL\`)`），**禁止使用 Drizzle `.update()`**：postgres/sqlite 的 `media_asset.updated_at` 带 `.$onUpdate(() => new Date())`钩子（Drizzle 应用层钩子，原生 SQL 不触发），Drizzle 更新会自动改写`updated_at`，违反“不更新 `updated_at`”约束；原生 SQL 不写 `updated_at` 即保持不变（无数据库 trigger）。**但 mysql 例外**：`schema.mysql.ts`的`media_asset.updated_at`是`.onUpdateNow()`，即 DDL 级 `ON UPDATE CURRENT_TIMESTAMP`（数据库层行为），任何原生 UPDATE（即使不写 `updated_at`）都会自动改写它。本任务部署为 postgres（`deploy/compose.env.example`与 CI 均为 postgres），实盘不触发；若未来在 mysql 执行`--apply`，`updated_at` 会被改写，需另行评估并单独批准。
- 不写审计日志；脚本输出 before/after 记录（控制台 + 可选 `--out=json`），作为回滚依据；回滚即把 before 值写回（另行批准后执行）。
- **生产 `--apply` 必须由业务方二次明确批准**（本规格不授权直接执行）。

### 4.3 管理端内嵌预览（最小缩略图）

- **列表**（`src/routes/admin/media.tsx`，"素材"列）：
  - 仅当 `asset.kind === 'image' && asset.publicUrl` 时，在标题上方渲染 `<img src={asset.publicUrl} alt={asset.title} loading="lazy" className="h-12 w-12 rounded border object-cover" />`；
  - 私有图片（`publicUrl` 为空）不渲染缩略图，布局保持现状（不产生破图、不新增占位）。
- **详情弹窗**（`src/routes/admin/-media-detail-dialog.tsx`）：
  - 仅当 `detailQuery.data.kind === 'image' && detailQuery.data.publicUrl` 时，在标题行下方渲染 `<img src={detailQuery.data.publicUrl} alt={detailQuery.data.title} className="max-h-40 w-full rounded border object-contain" />`（最大高度 160px，最小克制）；
  - 私有图片/视频不渲染预览，维持现有"打开公开资源地址"逻辑（图片有链接时仍保留）。
- 不引入图片处理/缩略图服务；直接消费既有 `publicUrl`（已实测可公开访问）。

### 4.4 测试

- `tests/backend/media-upload-runtime.test.mjs`：新增中文文件名用例，**乱码/中文文件名必须程序化构造**（multipart 头写入 `Buffer.from('截屏2026-08-13 21.03.05.png', 'utf8')` 字节，即真实浏览器行为），断言 `upload.file.filename` 为原始中文；现有 ASCII 用例保持通过。
- 新增 `tests/backend/media-filename-recovery.test.mjs`：`decodeMultipartFilename` 单元测试——① `Buffer.from(中文,'utf8').toString('latin1')` 构造的乱码恢复为中文（用 §1 四个示例）；② 正常 UTF-8 中文跳过（返回原值）；③ ASCII 不变；④ 无效 UTF-8 字节保持原样（如单字节 `0xE9` 单独出现）。
- 新增 `tests/admin-media-preview-contract.test.ts`（静态契约，参考 `tests/admin-route-usability.test.ts` 风格）：断言 `media.tsx` 素材列含 `publicUrl` 条件缩略图分支、`-media-detail-dialog.tsx` 含 `publicUrl` 条件预览分支。
- 数据脚本测试：对 `--dry-run` 输出与 `decodeMultipartFilename` 复用关系做静态断言（脚本 import 同一函数）；验收含 apply 后 `updated_at` 不变（见 §6）。
- 回归：`pnpm check`、`pnpm build` 通过；现有媒体契约测试（`media-upload-runtime`、`media-management-api-contract`、`admin-route-usability`、`remaining-spec-freeze-contract` 等）不因本改动破坏（已核对：spec 文件不被枚举、ASCII 用例不受影响）。

## 5. 数据 / 接口

- 无接口契约变更：`GET/POST/PATCH/DELETE /api/admin/media-assets*`、`/api/me/*` 均不变；`AdminMediaAsset` 字段（含 `publicUrl`）不变。
- `media_asset.original_name` 语义不变（上传文件名），仅显示值从乱码恢复为正确 UTF-8。
- 权威文档：`docs/backend/API.md`、`docs/backend/MEDIA.md`、`docs/backend/DATA_MODEL.md` 均无需改动（本任务无对外行为/数据模型变更）。

## 6. 验收

- [ ] 新上传中文文件名图片，媒体库 `originalName` 显示正常中文；ASCII 文件名与既有行为一致。
- [ ] `--dry-run` 输出与生产实测一致的待修清单（§1 四个示例均出现，且以字节精确形式比对）；`--apply` 后对应 `original_name` 恢复为中文，正常中文/ASCII 行零改动。
- [ ] apply 使用原生 SQL（源码/测试断言不使用 Drizzle `.update()` 更新 `media_asset`）；apply 后 `updated_at` 保持不变（postgres/sqlite 成立；mysql 因 DDL `ON UPDATE CURRENT_TIMESTAMP` 会自动改写，不在本验收范围——本任务部署为 postgres）；`UPDATE` 与 `SELECT` 均带 `deleted_at IS NULL`；无审计写入、无其他表写入。
- [ ] 媒体列表图片行显示 48px 缩略图；详情弹窗显示 ≤160px 预览；私有图片与视频不显示缩略图/预览。
- [ ] 单元/契约测试新增并通过（乱码串全部程序化构造，无 §1 字面量）；`pnpm check` 与 `pnpm build` 通过；现有测试无破坏。
- [ ] `git diff --check` clean；本任务 diff 仅包含：`multipart.ts`、`scripts/fix-media-filename-encoding.ts`、两个前端文件、两个/三个测试文件、本 spec。

## 7. 权威实现位置

- 解码实现：`src/modules/media/multipart.ts`（`decodeMultipartFilename` / `parseContentDisposition`）
- 数据修复：`scripts/fix-media-filename-encoding.ts`（复用 `decodeMultipartFilename`；原生 SQL 更新，`tsx scripts/with-env.ts` 执行）
- 列表缩略图：`src/routes/admin/media.tsx`
- 详情缩略图：`src/routes/admin/-media-detail-dialog.tsx`
- 测试：`tests/backend/media-upload-runtime.test.mjs`、`tests/backend/media-filename-recovery.test.mjs`、`tests/admin-media-preview-contract.test.ts`
