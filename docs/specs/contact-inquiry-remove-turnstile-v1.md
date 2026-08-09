# 商务留言移除 Turnstile 并加入蜜罐防护 v1

> 状态：`FROZEN`（本规格是本任务唯一实施依据；实现状态：`IMPLEMENTED`；生产部署与端到端实测 pending，待腾讯云 CVM 访问权限后执行并更新为 `VERIFIED`）
>
> 核对基准：分支 `codex/contact-remove-turnstile`（基于 `origin/main` @ `3c99ba2`，仅含本 spec 提交）。
> 实施完成后，本文件必须与代码、测试、`docs/backend/API.md`、`docs/backend/SECURITY.md`、`docs/backend/DEPLOYMENT.md`、`docs/FRONTEND.md` 保持同构；实现状态更新为 `VERIFIED`。

## 1. 目标

- 移除联系表单对 Cloudflare Turnstile 的全部依赖：前端脚本/组件/状态、请求字段、后端校验、环境变量、错误码、测试与文档。
- 恢复联系表单可用性：生产环境未配置 `TURNSTILE_SITE_KEY` 时表单曾卡在「安全验证未配置，当前无法提交」；本任务后表单无需任何外部人机验证即可提交。
- 以「隐藏蜜罐字段 + 既有服务端限流/去重」替代 Turnstile 的防刷职责，不新增任何第三方依赖。

## 2. 范围与边界

### 2.1 REQUIRED

**代码**

- `src/components/staraigc/contact-form.tsx`
  - 删除：`TURNSTILE_SCRIPT`、`window.turnstile` 类型声明、`challengeRef`、`widgetIdRef`、`turnstileToken` 状态、`turnstileConfigMessage` 与 `turnstileSiteKey` 相关逻辑、提交前置校验（`!turnstileSiteKey` / `!turnstileToken`）、成功/失败后的 `window.turnstile?.reset(...)`。
  - 删除 `usePublicConfig` 引用（表单不再消费 `/api/public/runtime-config`）。
  - 保留：字段校验、`submittingRef` 防重复提交、提交成功/失败状态与重试、`usePublicSiteConfig` 服务选项。
  - 新增：蜜罐隐藏输入 `website`（`display:none`、`tabIndex={-1}`、`autoComplete="off"`、`aria-hidden="true"`），随表单提交。
- `src/modules/inquiries/policy.ts`
  - `inquirySchema`：删除 `turnstileToken`；新增 `website: z.string().trim().max(200).optional()`；保留 `.strict()`。
  - `parseInquiryInput`：`website` 非空即抛 `INQUIRY_INVALID`（不写库）。
- `src/modules/inquiries/service.ts`：删除 `verifyTurnstile` / `assertTurnstileAccepted` / `TurnstileUnavailableError` 的 import 与调用；`createInquiry` 不再执行人机验证；限流、去重、通知、保留策略保持不变。
- `src/modules/inquiries/turnstile.ts`：整文件删除。
- `src/config/index.ts`：删除 `turnstile_site_key` / `turnstile_secret` / `turnstile_expected_hostname`。
- `src/modules/config/service.ts`：`getPublicRuntimeConfigs` 删除 `turnstile_site_key` 暴露分支。
- `src/lib/resp.ts`：删除 `INQUIRY_CHALLENGE_INVALID`（400）与 `INQUIRY_CHALLENGE_UNAVAILABLE`（503）的状态映射与消息映射。
- `.env.example`：删除 `TURNSTILE_SITE_KEY/SECRET/EXPECTED_HOSTNAME` 块；替换为说明「留言防刷为服务端内置（限流 + 去重 + 蜜罐），无外部服务依赖」。

**测试（与代码同 commit）**

- `tests/staraigc-contact.test.ts`：断言不再匹配 `turnstile` / `安全验证`；仍断言 `submittingRef` 防重复提交；新增断言蜜罐 `website` 字段存在。
- `tests/backend/api-malicious-input.test.mjs`：删除所有 `turnstileToken` 用例字段；保留未知字段拒绝用例；删除 `INQUIRY_CHALLENGE_UNAVAILABLE` 相关断言；新增「蜜罐非空拒绝」断言。
- `tests/backend/inquiry-concurrency.test.mjs`：删除 `TURNSTILE_SECRET/EXPECTED_HOSTNAME` 环境变量、`turnstileToken` 字段、turnstile 失败模式用例（5-6）与模块 mock/import；保留限流并发与去重用例；防泄漏断言改为不泄漏 `website`、`dedupeKey`、`ipHash`。
- `tests/backend/remaining-spec-freeze-contract.test.mjs`：Turnstile 相关断言替换为蜜罐与 `INQUIRY_RATE_LIMITED` 断言，并断言 `docs/backend/API.md` 不再匹配 `/Turnstile/`。

**文档（与代码同 commit，逐行核对）**

- `docs/backend/API.md`：L198（runtime-config 白名单）、L367、L381、L385、L386（请求体与校验契约）、L394（管理端响应不返回字段说明）。
- `docs/backend/SECURITY.md`：L127（公开留言防刷边界）、L165（失败场景清单）。
- `docs/backend/DEPLOYMENT.md`：L160（必需 Secret 清单，去掉 Turnstile secret/expected hostname）。
- `docs/backend/DATA_MODEL.md`：L186（dedupe_key 说明去掉 Turnstile 表述）。
- `docs/backend/INTEGRATION.md`：L268（联调 fixture 清单）。
- `docs/backend/ROADMAP.md`：L41（留言契约状态行）。
- `docs/FRONTEND.md`：L353（表单提交流程）。
- `docs/LEGAL_CONTENT_REVISION.md`：L18（第三方处理方清单，去掉 Cloudflare Turnstile；R2 保留）。
- `docs/dashboard/BACKEND-BLOCKERS.md`：L13（外部依赖联调清单）。

### 2.2 非目标

- 不改数据库结构（不新增列；`website` 不落库）。
- 不改管理端留言 API 契约、权限与保留策略。
- 不改限流阈值：IP 10 分钟 5 次、24 小时 20 次、全局 1 小时 100 次、500ms 最小间隔、去重窗口 10 分钟。
- 不切换/引入腾讯云验证码或其他第三方验证（如后续需要，另立 spec）。
- 不修改主工作树现有未提交改动（`docs/FRONTEND.md`、`docs/backend/API.md` 等 WIP 由用户另行协调合并）。

## 3. 现状与决策

- 现状：前端动态加载 `https://challenges.cloudflare.com/turnstile/v0/api.js`，大陆网络不可达/不稳定；生产未配置 `TURNSTILE_SITE_KEY`，`GET /api/public/runtime-config` 无该字段，表单按代码逻辑卡在「安全验证未配置，当前无法提交」，线上联系功能实际不可用。
- 决策：Turnstile 无后台配置入口（线上 admin `/api/admin/config` 共 24 组 / 77 项，无相关项），只能代码 + 环境层处理。采用方案 A：直接移除，服务端防刷已具备，蜜罐低成本覆盖「全字段自动填充」类机器人。
- 蜜罐语义：`website` 对真人不可见；非空即视为机器人 → `400 INQUIRY_INVALID`，不写留言。

## 4. 数据 / 接口

- `POST /api/public/inquiries` 请求体：`email, name, service` 必填；`company, budget, message, website` 可选；`website` 非空 → `400 INQUIRY_INVALID`。trim 后上限依次 `254/100/200/50/100/10000/200` 字符，拒绝控制字符与 HTML 标签。
- 删除错误码 `INQUIRY_CHALLENGE_INVALID`、`INQUIRY_CHALLENGE_UNAVAILABLE`；保留 `INQUIRY_INVALID`、`INQUIRY_RATE_LIMITED`（429）。
- `GET /api/public/runtime-config` 不再返回 `turnstile_site_key`；白名单其余字段不变。
- 权威文档：`docs/backend/API.md`（留言契约）、`docs/backend/SECURITY.md`（防刷边界）。

## 5. 验收

- [x] `grep -rn "turnstile\|Turnstile\|TURNSTILE\|安全验证\|INQUIRY_CHALLENGE" src/ tests/ docs/ .env.example` 为空（除本 spec 中“删除/移除”的说明性文字外；本 spec 文件自身除外）。
- [x] `pnpm check` 全绿（format + typecheck + test）。
- [x] `pnpm verify` 全绿（db 迁移校验 + build + check + audit）。
- [x] 联系表单无需任何验证码即可提交；快速重复点击仍被 `submittingRef` 拦截（代码 + `tests/staraigc-contact.test.ts` 断言；e2e 未在本分支运行）。
- [x] 携带非空 `website` 的请求返回 `400 INQUIRY_INVALID` 且不写留言（`parseInquiryInput` 在持久化前拒绝，`tests/backend/api-malicious-input.test.mjs` 断言）。
- [x] 限流、去重、通知、保留策略行为不回退（既有恶意输入/并发/契约测试通过）。
- [ ] 部署后生产实测：`/api/public/runtime-config` 无 `turnstile_site_key`；真实提交一条测试留言成功并在管理端可见（待腾讯云 CVM 访问权限，部署 pending）。

## 6. 权威实现位置

- 前端表单：`src/components/staraigc/contact-form.tsx`
- 输入校验：`src/modules/inquiries/policy.ts`
- 留言服务：`src/modules/inquiries/service.ts`
- 错误映射：`src/lib/resp.ts`
- 配置：`src/config/index.ts`、`src/modules/config/service.ts`、`.env.example`
- 回归测试：`tests/staraigc-contact.test.ts`、`tests/backend/api-malicious-input.test.mjs`、`tests/backend/inquiry-concurrency.test.mjs`、`tests/backend/remaining-spec-freeze-contract.test.mjs`

## 7. 风险与回撤

- 风险：移除人机验证后，绕过限流的自动化脚本可能产生垃圾留言；现有限流（IP 10 分钟 5 次 / 24h 20 次、全局 100/h）+ 去重已能显著压制；如垃圾增多，再叠加腾讯云验证码（另立 spec）。
- 回撤：代码层 revert 本分支即可恢复 Turnstile 代码路径（注意：生产未配 site key，恢复后表单仍不可用）；部署层回滚镜像 tag。
- 部署依赖：需腾讯云 CVM 访问（SSH + docker compose），在发布窗口内完成镜像更新与表单端到端验证。

## 8. 部署顺序与依赖

1. 本分支实现完成，`pnpm check` 与 `pnpm verify` 全绿，本 spec 实现状态更新为 `IMPLEMENTED`（已完成，2026-08-09；部署 3-5 待腾讯云 CVM 访问权限后执行，届时更新为 `VERIFIED`）。
2. 合并/推送后 CI 构建镜像（按 `docs/backend/DEPLOYMENT.md`：ghcr.io → 腾讯云 CCR）。
3. 服务器：从环境文件中删除 `TURNSTILE_*`（推荐，非必需），`docker compose pull` + 重启 app。
4. 就绪检查 `/health/ready`；生产表单端到端提交一条测试留言，管理端确认可见。
5. 验收全部通过后，本 spec 实现状态更新为 `VERIFIED`。
