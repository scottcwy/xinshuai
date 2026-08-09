# 生产加固批次 A：发布阻断与上线前代码/配置闭环 v1

> 状态：`FROZEN`（本规格是批次 A 的唯一实施依据；实现状态：`IMPLEMENTED`）
>
> 核对基准：最新 main = `551b059`（2026-08-09 拉取确认）。本批次只做代码与仓库配置修复，不涉及 CVM 运维取证（批次 C）与认证/审计功能（批次 B）。实施完成后，本文件与代码、CI、Compose、Caddyfile 必须保持同构。

## 1. 目标

消除生产发布阻断（依赖审计 HIGH）并闭环上线前必须修复的仓库内配置项，使 `pnpm verify` 恢复绿色、Docker 日志轮转生效、客户端 IP 不可伪造、生产构建不暴露开发路由。

## 2. 范围与边界

### 2.1 REQUIRED

- A1 依赖漏洞：`vite > postcss > nanoid@3.3.12`（HIGH，需 ≥3.3.17）。在 `package.json` 的 `pnpm.overrides` 增加带范围键的 `"nanoid@^3": "3.3.17"`，并更新 lockfile（`pnpm up nanoid@3.3.17` 或 `pnpm install` 后重新解析）。禁止使用无范围键的 `"nanoid": "3.3.17"`（会强制覆盖顶层 `nanoid@^5`）。advisory GHSA-28wg-ghj8-5hjv 同时覆盖顶层 `nanoid@5.1.7`（>=4.0.0 <5.1.16），因此顶层直接依赖 `nanoid@^5` 一并解析升到 `5.1.16`（满足声明范围 `^5.0.0`，仅 lockfile 变更，不改依赖声明）。
- A2 日志轮转：`compose.prodlike.yml` 六个服务（postgres、clamav、migrate、app、media-worker、caddy）全部增加 `logging: { driver: json-file, options: { max-size: "10m", max-file: "5" } }`。
- A3 客户端 IP 可信：`deploy/Caddyfile` 的 `reverse_proxy app:3000` 改为块语法 `reverse_proxy app:3000 { header_up X-Forwarded-For {remote_host} }`，强制用真实客户端 IP 覆盖请求头，禁止客户端自造 X-Forwarded-For 绕过限流。
- A4 CI 权限：`.github/workflows/production-readiness.yml` 的 `deployment-blackbox` 与 `real-media-smoke` 两个 job 增加 job 级 `permissions: { contents: read, deployments: write }`（不放大其他 job）。
- A5 开发路由：`src/routes/dev/orb.tsx` 与 `src/routes/dev/learning-status.tsx` 增加 `beforeLoad` 守卫，`import.meta.env.PROD` 为真时重定向到首页，生产不可达。

### 2.2 非目标

- 不做批次 B 内容（认证限流、认证审计、写接口限流、Worker stale 告警脚本）。
- 不建立 CVM 自动化部署 workflow，不接 CCR 同步。
- 不触碰本地 main 工作树的未提交改动。
- 不调整限流阈值、不新增限流逻辑（A3 只为批次 B 提供可信 IP 前提）。

## 3. 现状问题与决策

以下为最新 main（`551b059`）核对后仍成立的缺口：

- `pnpm audit --audit-level=high` 当前返回 4 个 HIGH：postcss 依赖链 `nanoid@3.3.12`（3 个）与顶层直接依赖 `nanoid@5.1.7`（1 个，GHSA-28wg-ghj8-5hjv 覆盖 >=4.0.0 <5.1.16），而 `pnpm verify` 与 CI quality job 都执行该 audit → CI 红 → 不发布 GHCR 镜像。这是发布阻断，必须先行修复（A1）。
- 文档（SECURITY.md / DEPLOYMENT.md）要求 Docker 日志轮转，但 `compose.prodlike.yml` 无任何 `logging:` 配置，默认 json-file 无上限，长期生产会撑爆磁盘（A2）。
- Caddy 默认将客户端 IP 追加到 X-Forwarded-For 末尾，应用取首段 → 客户端可自造头绕过 IP 限流；批次 B 的限流依赖可信 IP，A3 是其前提。
- `production-readiness.yml` 顶层只有 `contents: read`，引用带保护规则 `environment:` 的 job 需要 `deployments: write`（A4）。
- `/dev/*` 两个路由被打进生产构建并可公开访问（无数据泄露，但不应暴露）（A5）。

已在最新 main 修复、**不在本批次范围**：worker healthcheck 已接 `src/workers/media-healthcheck.ts`；`pnpm ops:validate` 脚本已存在。实施者不得重复实现这两项。

## 4. 数据 / 接口

- 无数据模型变更；A1 只改依赖解析，A2-A5 只改配置与路由守卫。
- A3 生效后：应用从 `x-forwarded-for` 首段取到的即为 Caddy 覆盖后的真实客户端 IP；若未来接入腾讯云 CDN/WAF，需重新评估代理链（届时更新本规格）。

## 5. 验收

- `pnpm audit --audit-level=high` 通过（0 HIGH）；`pnpm why nanoid` 显示 postcss 路径解析到 3.3.17。
- CI（backend-quality.yml）`pnpm verify` 全绿；production-readiness 两个 job 在 staging environment 手动触发一次，审批门禁与黑盒/媒体 smoke 正常通过。
- `docker compose config --quiet` 通过；`compose.prodlike.yml` 每个服务存在 `logging` 且 `max-size`/`max-file` 正确。
- Caddy 配置可被 `caddy validate` 接受（可本地容器验证）；生产请求中 `X-Forwarded-For` 首段为真实客户端 IP（用 curl 带伪造头验证）。
- 生产构建后 `GET /dev/orb`、`GET /dev/learning-status` 返回重定向或 404。

## 6. 风险与回撤

- 全部为低风险配置/脚本改动；无数据迁移。
- 回撤方式：revert 本 PR（A1 同时回退 lockfile）。
- A3 若未来引入 CDN，需按第 4 节重新评估；在 CDN 接入前保持覆盖策略。
