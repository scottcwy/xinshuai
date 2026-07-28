# 浮光AIGC 官网与课程平台

本仓库是基于 TanStack Start 的单体应用，包含浮光AIGC官网、内部 Dashboard、认证与账户页面，以及课程、媒体、资格、订单和内容管理 API。代码和当前可运行行为是事实来源；文档按下面的职责边界维护。

## 文档入口

| 主题                           | 唯一事实来源                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------- |
| 官网页面、视觉、响应式与交互   | [`docs/FRONTEND.md`](./docs/FRONTEND.md)                                     |
| Dashboard 稳定信息架构与工作流 | [`docs/dashboard/README.md`](./docs/dashboard/README.md)                     |
| Dashboard 当前阻塞             | [`docs/dashboard/BACKEND-BLOCKERS.md`](./docs/dashboard/BACKEND-BLOCKERS.md) |
| 后端总览与文档导航             | [`docs/backend/README.md`](./docs/backend/README.md)                         |
| API 契约                       | [`docs/backend/API.md`](./docs/backend/API.md)                               |
| 数据模型                       | [`docs/backend/DATA_MODEL.md`](./docs/backend/DATA_MODEL.md)                 |
| 安全规则                       | [`docs/backend/SECURITY.md`](./docs/backend/SECURITY.md)                     |
| 生产部署                       | [`docs/backend/DEPLOYMENT.md`](./docs/backend/DEPLOYMENT.md)                 |
| 法律页面待修订项               | [`docs/LEGAL_CONTENT_REVISION.md`](./docs/LEGAL_CONTENT_REVISION.md)         |

架构决策记录位于 [`docs/backend/adr/`](./docs/backend/adr/README.md)。已完成的实施计划、临时审查报告和浏览器输出不作为长期文档保留。

## 本地开发

```bash
pnpm install
cp .env.example .env.development
pnpm db:setup
pnpm db:migrate
pnpm rbac:init --admin-email=admin@example.com --admin-password=your-password
pnpm dev
```

本地环境变量放在被 Git 忽略的 `.env.development`，默认数据库也是 PostgreSQL；生产数据库使用 PostgreSQL，权威 Schema 为 `src/config/db/schema.postgres.ts`。生产默认部署是腾讯云 CVM 上的 Caddy、TanStack Start、PostgreSQL、ClamAV 和独立 Media Worker；Cloudflare Workers Skill 仅是显式选择时使用的替代方案。
`pnpm dev` 会在启动 Vite 前按 `DATABASE_PROVIDER` 同步当前 Schema；切换数据库方言后无需手动复制 Schema 文件。

## 常用检查

```bash
pnpm check
```

`pnpm check` 依次执行格式检查、类型检查和全部自动化测试（包括
`tests/backend/`、顶层 `tests/` 与 `src/**/*.test.ts`）。与 CI 完全一致的发布前检查使用
Node `22.22.0`、pnpm `10.30.0` 和 PostgreSQL `16.10`：

```bash
nvm use
pnpm install --frozen-lockfile
DATABASE_PROVIDER=postgres pnpm verify
```

`pnpm verify` 在 `check` 之后实际执行全部 Drizzle migration、migration
一致性检查、high 等级依赖审计和 PostgreSQL 生产构建。数据库必须是可丢弃的本地或 CI
临时库，并在执行前通过环境变量提供 `DATABASE_URL`；不能把该命令直接指向生产库，也不要
把数据库凭据写进命令或版本库。

Pull Request 和 `main` Push 统一进入 `.github/workflows/backend-quality.yml`。PR 在
`pnpm verify` 后只构建镜像；`main` 或 `v*` Tag 只有质量门禁通过后才构建一次并推送
GHCR。镜像标签为 `sha-<40 位 Git SHA>`，`main` 另外更新 `main` 标签，`v*` Tag
另外生成同名版本标签。生产部署尚未接入仓库自动化，具体边界、审批、健康检查、Smoke
Test 和回滚见 [`docs/backend/DEPLOYMENT.md`](./docs/backend/DEPLOYMENT.md)。

## 约束

- 官网、`/learn` 和 `/admin` 共用 better-auth Cookie Session。
- 内置管理角色只有 `admin` 和 `teacher`；教师访问课程资源必须执行 `course_teacher` 对象范围校验。
- 官网不提供课程在线支付；V1 课程订单由 Dashboard 手工创建。
- Dashboard 当前阻塞只能记录在 `docs/dashboard/BACKEND-BLOCKERS.md`，稳定文档不得复制状态快照。

本项目为专有软件，许可条款见 [`LICENSE`](./LICENSE)。
