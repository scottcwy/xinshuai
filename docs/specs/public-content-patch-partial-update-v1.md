# 公开内容 PATCH 部分更新契约 v1

> 状态：`FROZEN`

- 目标：公开内容四类资源（案例 / 团队成员 / 品牌 / 社交账号）的管理端 `PATCH` 必须是真正的部分更新——未提供的字段保持原值，不得被创建默认值覆盖。
- 实现状态：`VERIFIED`（代码已存在并通过验收）。

## 背景 / 根因

- 创建 schema 的字段带默认值：`isActive=false`、`coverImageAssetId/videoAssetId=null`、`sections=[]`、`websiteUrl/url=null`、`portfolioCaseIds=[]` 等。
- 旧实现用 `createSchema.partial()` 作为 PATCH 解析器；Zod 的 `.partial()` **不会取消 `.default()`**，缺失字段会被填充默认值。
- 线上后果：
  - 编辑保存（PATCH 不携带 `isActive`）→ 被默认成 `false` → 资源静默停用；
  - 切换激活（PATCH 只携带 `{ isActive: true }`）→ 其余字段被默认成 `null/[]` → 封面、视频、内容区块、关联案例被清空；
  - 两步互相拆台，导致“已绑定资产 + 已激活”在界面上无法达成。

## 范围 / 边界

### 范围

- 四个管理端 `PATCH` 解析器：`portfolio`、`team`、`brands`、`social-accounts`。
- PATCH 请求体语义：显式提供的字段才写入；未提供字段保持原值。
- 前端编辑保存与「激活 / 停用」切换在修复后的行为。

### 非目标

- 不改变创建默认值（新资源创建仍默认 `isActive=false`）。
- 不改变公开读取契约（列表 / 详情字段不变）。
- 不改变前端提交字段清单（编辑表单仍提交除 `isActive` 外的完整字段）。
- 不处理「激活 / 停用切换后编辑表单被清空」的独立 UI 展示问题。

## 数据 / 接口

- `PATCH /api/admin/{portfolio|team|brands|social-accounts}/:id` 请求体 = 显式提供的字段子集，禁止携带“未提供字段的默认值”。
- 语义：未提供 = 保持不变。服务层以 `undefined` 判断字段是否变化（`!== undefined` 或 `Object.keys(value).length > 0`）。
- 权威文档：`docs/backend/API.md`（“PATCH 为部分更新：未提供的字段保持原值，不应用创建默认值”）。

## 验收

- [x] `parsePortfolioPatch({})`、`parseTeamPatch({})`、`parseBrandPatch({})`、`parseSocialAccountPatch({})` 返回 `{}`，不产生任何默认值。
- [x] 显式 `isActive: false`、`coverImageAssetId: null`、`sections: []` 等仍可正常写入。
- [x] 创建 schema 仍默认 `isActive=false`，语义不回退。
- [x] 未知字段仍被 `.strict()` 拒绝。
- [x] 前端「编辑保存」不再改变 `isActive`；「激活 / 停用」不再清空封面、视频、sections、关联。
- [x] `tests/public-content-patch-contract.test.mjs` 通过；`pnpm test` 全绿。

## 权威实现位置

- PATCH 解析器：`src/modules/public-content/policy.ts`（`portfolioPatchSchema` / `teamPatchSchema` / `brandPatchSchema` / `socialAccountPatchSchema` 与 `parse*Patch`）。
- 服务层 undefined 语义：`src/modules/portfolio/service.ts`、`src/modules/team/service.ts`、`src/modules/brands/service.ts`、`src/modules/social-accounts/service.ts`。
- 回归测试：`tests/public-content-patch-contract.test.mjs`。
