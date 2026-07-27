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
| 学员端产品与接口规格           | [`spec/learner-academy.md`](./spec/learner-academy.md)                       |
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

本地环境变量放在被 Git 忽略的 `.env.development`。生产数据库使用 PostgreSQL，权威 Schema 为 `src/config/db/schema.postgres.ts`。生产默认部署是腾讯云 CVM 上的 Caddy、TanStack Start、PostgreSQL、ClamAV 和独立 Media Worker；Cloudflare Workers Skill 仅是显式选择时使用的替代方案。

## 常用检查

```bash
pnpm exec tsc --noEmit --pretty false
pnpm test:backend
pnpm build
```

具体环境变量、迁移、备份、恢复和发布流程以 [`docs/backend/DEPLOYMENT.md`](./docs/backend/DEPLOYMENT.md) 为准，不能从旧 ShipAny 模板说明推断当前生产能力。

## 约束

- 官网、`/learn` 和 `/admin` 共用 better-auth Cookie Session。
- 内置管理角色只有 `admin` 和 `teacher`；教师访问课程资源必须执行 `course_teacher` 对象范围校验。
- 官网不提供课程在线支付；V1 课程订单由 Dashboard 手工创建。
- Dashboard 当前阻塞只能记录在 `docs/dashboard/BACKEND-BLOCKERS.md`，稳定文档不得复制状态快照。

本项目为专有软件，许可条款见 [`LICENSE`](./LICENSE)。
