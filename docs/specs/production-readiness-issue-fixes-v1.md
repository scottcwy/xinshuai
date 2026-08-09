# 生产只读测试问题修复批次 v1

> 状态：`FROZEN`（本规格是本批次唯一实施依据；实现状态：P1/P3/P5 为 `VERIFIED`（本地契约 + e2e 验证通过）、P2 为 `IMPLEMENTED`（CI 门禁已接线，真实部署待验证）、P7 为 `VERIFIED`（接线已修复：service 层 7 处解析调用均传入 `document.schemaVersion`，契约测试 9/9 + e2e 通过）、P4 数据修复与 P6 业务核对为 `待发布窗口 / 待业务确认`）
>
> 核对基准：整合后 `dev`（基线 `d518484` + 本批次 PR-1/PR-2/PR-3 合并，见 §7）；生产只读实测（2026-08-09）：`/health/version` 报告 `f869d89`，但实际部署行为与 `b74606a`（2026-08-07 移除 SaaS 路由）之后的代码一致，即 revision 与部署代码解绑。实施完成后，本文件与代码、CI、`docs/backend/API.md`、`docs/backend/DEPLOYMENT.md`、`docs/backend/OPERATIONS_ACCEPTANCE.md` 必须保持同构。

## 1. 目标

消除 2026-08-09 生产只读测试发现的高/中风险问题：线上编辑案例会破坏数据的 PATCH 默认值污染；revision 上报与实际部署代码不一致；案例视频已就绪但前端无播放器；占位数据直接上公网；sitemap 缺案例页；site-config 空壳字段待业务核对；站点内容 `schemaVersion` 无迁移路径。

## 2. 范围与边界

### 2.1 REQUIRED

#### P1 提交并部署 PATCH 部分更新修复（测试报告 A1）— 实现状态：`VERIFIED`（本地验证通过）

- 依据：`docs/specs/public-content-patch-partial-update-v1.md`（`FROZEN`，实现已存在于本地工作区，未提交）。
- 提交范围：`src/modules/public-content/policy.ts` 的 `portfolioPatchSchema` / `teamPatchSchema` / `brandPatchSchema` / `socialAccountPatchSchema` 与 `parse*Patch`；四个服务层以 `undefined` 判断字段是否变化；`tests/public-content-patch-contract.test.mjs`；spec 实现状态同步。
- 部署前数据核对：生产 `portfolio_case` 仅 1 条且资产完好（`coverImageAssetId`、`videoAssetId`、`sectionsJson='[]'`、`isActive=true`），确认未被旧缺陷破坏。
- 部署后回归：admin 对生产案例执行一次「编辑保存」与「激活/停用切换」（发布窗口内，人工确认），案例的资产与 `isActive` 保持不变。

#### P2 修复 revision 上报 / 部署追踪（测试报告 C1）— 实现状态：`IMPLEMENTED`（门禁在下次真实部署时验证）

- 现状：`src/routes/health/version.ts` 只读 `process.env.BUILD_REVISION`；生产报告 `f869d89` 但实际部署代码 ≥ `b74606a`，revision 与代码解绑，`/health/version` 不可信。
- REQUIRED：
  - 部署链路（CI 或受控发布流程）构建时注入 `BUILD_REVISION = git rev-parse HEAD`，禁止手工/过期传参；镜像 tag/digest 与 `BUILD_REVISION` 同源。
  - 生产部署后立即执行 `production-readiness.yml` 的 `deployment-blackbox`（`OPS_EXPECTED_REVISION` 必须等于实际 `GET /health/version` 返回值，不一致 pipeline 失败）；若生产仍走手动部署，则该门禁进入发布 checklist 强制项。
  - 契约测试扩展：`tests/backend/deployment-contract.test.mjs` 断言构建产物中 `/health/version` 的 revision 与构建时 git HEAD 一致。
- 附加：本批次完成后更新 `docs/backend/OPERATIONS_ACCEPTANCE.md`，明确“生产 = 哪个 commit”的证据要求（revision + 行为指纹双确认）。

#### P3 部署案例视频 UI（测试报告 A2）— 实现状态：`VERIFIED`（本地验证通过）

- 决策：**采用“部署视频 UI”**，不修改公开 API 契约（`hasVideo` 语义与播放授权接口已 `FROZEN`）。
- 提交范围：`src/components/staraigc/portfolio-video.tsx`、`src/blocks/staraigc/portfolio-page.tsx`（详情页视频区块）、`src/lib/staraigc-public-content.ts`（`PublicPortfolioPlayback` 类型与请求 helper）、`tests/staraigc-portfolio-video.contract.test.mjs`。
- `hls.js@^1.6.16` 已在 `package.json` 依赖中，无新增依赖。
- 部署前约束：UI 未上线前，运营不得给案例绑定 `videoAssetId`（避免 `hasVideo=true` 但无播放器）；本项必须与 P1 同批部署。
- 播放链路验收（发布窗口，只读红线外）：POST playback-token → manifest → 播放；播放日志脱敏（`[REDACTED]`）；公开播放限流 60 次/小时/IP 生效。

#### P4 清理占位数据并加质量门禁（测试报告 A3）— 实现状态：质量门禁已入库；数据修复 `待发布窗口`

- 数据修复（生产写操作，须在审批发布窗口执行，先备份；走既有草稿/发布或管理端编辑机制，可回滚）：
  - 案例 `overview="11111111"` → 替换为真实概述或置空（公开详情已有 `overview ? ... : null` 兜底，置空不渲染）。
  - `client=""`、`lead="sseeaa"` → 填真实值；无法填真实值时，公开详情 meta 区对空值渲染 `—`（代码微调：空值不渲染空 `<dd>`）。
- 质量门禁（REQUIRED，防再犯）：`parsePortfolioCreate/Patch` 对 `overview` 拒绝纯数字/占位符文本（如全数字串、`11111111` 类）；`client`/`lead` 保持可空，但空值在前端有明确兜底展示。
- 验收：生产公开数据无占位文案；新建/编辑案例无法保存纯数字占位概述。

#### P5 补齐 sitemap（测试报告 A4）— 实现状态：`IMPLEMENTED`

- `src/routes/sitemap[.]xml.ts`：
  - `STATIC_PATHS` 增加 `/portfolio`（changefreq/priority 参照业务页）。
  - 动态枚举 active 案例详情 `/portfolio/:id`（复用公开查询：`isActive=true` 且未删除，`lastmod=updatedAt`），与 blog 相同的 try/catch fallback（DB 不可达时仍输出静态路径）。
- 验收：生产 sitemap 含 `/portfolio` 与全部 active 案例详情；多语言 alternates 正常；`robots.txt` 不变。

#### P6 site-config 空壳字段业务核对（测试报告 B4）— 实现状态：`待业务确认`

- 核对清单（人工/业务确认，结论回写本文件或 `docs/backend/OPERATIONS_ACCEPTANCE.md`）：
  - `learningOnlineCount=0 / learningActiveCount=0`：确认是“功能未上线”还是应展示；0 时首页学习卡片隐藏（代码既定行为）；如需上线，回填真实数据源。
  - `contactPhone=null / address=null`：确认是否回填；不回填时页脚/联系页对空联系方式显示明确占位文案（如“联系方式整理中”）而非空白。
  - `inquiryServices` 仅 1 项：确认是否扩展到与 home-content.businesses（4 项）对齐。
- 代码侧微调（视核对结论）：页脚/联系页空值兜底文案。

#### P7 站点内容 schemaVersion 迁移路径（测试报告 B1）— 实现状态：`IMPLEMENTED`

- REQUIRED（机制 + 测试，不迁移现有数据）：
  - `src/modules/site-content/policy.ts` 的 `parseStoredSiteContentForKey` 按文档 `schemaVersion` 选择解析器，并支持 `MIGRATIONS: Record<number, (content) => content>` 链（v1 为恒等）。
  - 解析失败分类：`schemaVersion` 高于代码支持版本 → 稳定错误码（如 `SITE_CONTENT_SCHEMA_TOO_NEW`，HTTP 503/409），不得把内部细节暴露公网；可迁移 → 迁移后解析。
  - 写入（draft / publish / rollback）保持文档 `schemaVersion` 为当前代码版本。
- 验收：契约测试覆盖 v1 数据正常解析、未知更高 `schemaVersion` 返回稳定错误码、迁移链可插拔。

### 2.2 非目标

- 不做 CVM/CCR 自动化部署通道（本批次只修 revision 绑定与门禁，不新建部署 workflow）。
- 不改公开内容 API 契约（`hasVideo`、公开响应字段、缓存头不变）。
- 不迁移现有 site-content 数据 schema（P7 只建机制与测试）。
- 不覆盖批次 A（A1-A5）与批次 B（B1-B6）已定义范围；本文件不重复其内容。
- 不删除已发布版本历史；P4 数据修复只更新当前内容并生成新版本。

## 3. 现状问题与决策

- P1：HEAD 的 `parsePortfolioPatch = portfolioCreateSchema.partial().strict()`，Zod `.partial()` 不取消 `.default()`；编辑保存（不带 `isActive`）会把案例静默置为 `isActive=false`，激活/停用切换（只带 `isActive`）会清空封面/视频/sections。前端 `src/routes/admin/cases.tsx` 的 editMutation 与 toggleActiveMutation 恰是这两种请求形态。修复代码已存在于本地工作区并配套契约测试，本批次只负责提交、部署与数据核对。
- P2：生产实测 `/pricing`、`/signup`、`/faq` 为 404 且 sitemap 无 `/pricing`，与 f869d89（含 `src/routes/pricing.tsx`、sitemap 含 `/pricing`）矛盾；生产实际代码 ≥ `b74606a`。`Dockerfile` 已强制 `BUILD_REVISION`/`VITE_APP_URL` 非空，问题在 CI/部署传参或构建缓存。
- P3：公开详情 API 已返回 `hasVideo:true`（videoAssetId 与 HLS 就绪），但 HEAD 详情页无视频区块，`portfolio-video.tsx` 为未跟踪本地文件。决策：部署 UI（契约不可逆），并在部署前约束运营不绑定 `videoAssetId`。
- P4：schema 只做长度/HTML 校验，无内容质量校验；生产 `overview="11111111"`、`client=""`、`lead="sseeaa"` 直接渲染到公网详情页。
- P5：HEAD 与 f869d89 的 `STATIC_PATHS` 均无 `/portfolio`；动态案例详情从未进入 sitemap；生产 sitemap 实测只有 4 个静态路径。
- P6：site-config 的 `learningOnlineCount/ActiveCount=0`、`contactPhone/address=null`、`inquiryServices` 仅 1 项；代码对 0/空均有既定隐藏行为，是否反映真实业务需人工核对。
- P7：`siteContentDocument.schemaVersion` 恒为 1；`parseStoredSiteContentForKey` 解析失败一律转 `INTERNAL_ERROR`“站点内容数据损坏”（500）。将来 schema 变更无迁移路径，属设计欠账；本批次建机制，不预测新 schema 内容。

## 4. 数据 / 接口

- 无数据模型变更。P4 为数据修复（走既有内容编辑/版本机制），P7 为解析机制。
- P5 接口：`/sitemap.xml` 输出新增 `/portfolio` 与 `/portfolio/:id` 条目（多语言 alternates 沿用现有 `localizeUrl`）。
- P2 接口：`/health/version` 契约不变（`{ revision }`，`Cache-Control: no-store`），新增部署门禁与契约测试。
- P7 错误码：新增 `SITE_CONTENT_SCHEMA_TOO_NEW`（映射 503 或 409），同步 `src/lib/resp.ts` 与 `docs/backend/API.md`；`SITE_CONTENT_SCHEMA_INVALID` 语义不变。

## 5. 验收

- P1：`tests/public-content-patch-contract.test.mjs` 全绿；生产 admin 编辑保存/激活切换回归通过；生产案例资产与 `isActive` 不变。
- P2：`pnpm test:backend` 的 deployment 契约测试通过；生产部署后 `OPS_EXPECTED_REVISION` 与实际 `/health/version` 一致；workflow 或发布 checklist 强制该门禁。
- P3：详情页出现播放器并可播放；`hasVideo` 契约不变；播放日志脱敏验收通过；限流生效。
- P4：生产无占位文案；空 `client/lead` 在公开详情有明确兜底；质量门禁测试覆盖。
- P5：生产 sitemap 含 `/portfolio` 与全部 active 案例详情；`curl /sitemap.xml` 与代码一致。
- P6：核对结论记录在案；空值兜底文案上线（如需要）。
- P7：`src/modules/site-content/service.ts` 的 7 处 `parseStoredSiteContentForKey` 调用均传入 `document.schemaVersion`（`documentData`/`getPublishedContent`/`updateSiteContentDraft` 审计/`publishSiteContent`/`listSiteContentVersions`/`rollbackSiteContent`/`getPublicSiteContent`）；新增 service 层接线契约测试（`tests/backend/site-content-schema-migration-contract.test.mjs`，断言每个解析调用显式携带 `schemaVersion`）；契约测试 9/9、e2e 通过；`pnpm verify` 全绿。
- 本地 e2e 验证（2026-08-09，隔离 Playwright sqlite 环境 + e2e admin fixture，新增 `tests/e2e/prod-readiness-issue-fixes.spec.ts`，`BASE_URL=http://127.0.0.1:4173 npx playwright test tests/e2e/prod-readiness-issue-fixes.spec.ts`）：
  - P1：编辑保存（PATCH 不带 `isActive`）保持 `isActive=true`；激活切换（PATCH 只带 `isActive`）保持资产/sections/overview —— 通过；
  - P4：`overview='11111111'` 返回 `400 PORTFOLIO_INVALID`；公开详情空 `client/lead` 显示 `—` —— 通过；
  - P3：`hasVideo=false` 详情页不渲染「案例视频」区块 —— 通过；
  - P5：sitemap 含 `/portfolio` 与 active 案例详情 URL —— 通过；
  - P7：site-config/home-content 发布 + 公开读取 `schemaVersion=1` —— 通过（正向路径）；接线契约测试断言 service 层每个解析调用携带 `document.schemaVersion` —— 通过；
  - 回归：`public-pages-quality.spec.ts` + `route-navigation.spec.ts` 共 13/13 通过。
- 总体验收：`pnpm check` 与 `pnpm verify` 全绿；本批次改动与 `docs/backend/API.md` / `OPERATIONS_ACCEPTANCE.md` 同步。

## 6. 风险与回撤

- P1：修复已在本地验证（测试存在），提交即部署；回撤 = revert PR。
- P2：只改 CI/发布流程与测试，不碰运行时代码；回撤 = 恢复旧流程配置。
- P3：`hls.js` 已在依赖；播放链路需发布窗口验收；回撤 = 条件渲染区块可快速移除。
- P4：生产数据写操作，先备份并走版本机制，可回滚到上一发布版本。
- P5：低风险 SSR 路由改动；DB 不可达 fallback 已存在。
- P6：人工核对为主，代码改动极小。
- P7：新增解析机制不影响现有 v1 数据；新增错误码需同步文档。

## 7. 部署顺序与依赖

1. PR-1：P1 + P3（代码与测试一起提交并部署；P3 依赖 P1 的提交流程与 P2 的 revision 门禁）。
2. PR-2：P5 + P2（sitemap + revision 门禁接线；P2 在下次部署时验证）。
3. 发布窗口运维：P4 数据修复 + P6 业务核对（人工）。
4. PR-3：P7（独立评审，可与 P4/P6 并行）。
5. 每步部署后执行 `deployment-blackbox`（`OPS_EXPECTED_REVISION` 与 `/health/version` 一致）。
