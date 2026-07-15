# 星枢 AI 官网全站 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use minipowers:subagent-driven-development (recommended) or minipowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 TanStack Start 项目中完成星枢 AI 全部 P0 官网路由的高保真实现、自动化测试和三档浏览器验收。

**Architecture:** 路由只处理 loader/head/参数/404并挂载零配置 blocks；`src/blocks/staraigc/` 从 `src/content/staraigc/` 取数并组装纯 props 组件；`src/components/staraigc/` 提供公共壳、媒体、筛选、详情和表单。首页继续复用现有 `OrbBackground`，只扩展局部定位契约。

**Tech Stack:** TanStack Start、React 19、TypeScript strict、Tailwind CSS 4、TanStack Form、zod、motion、Node test runner、WebGL。

## Global Constraints

- 保留现有 OrbBackground shader、默认 props、星空、blur、fallback、reduced-motion、清理与 `/dev/orb`。
- 静态业务数据集中于 `src/content/staraigc/`；组件不读取业务内容；内部导航使用 locale-aware Link。
- 不修改后台、认证、支付、数据库、学院学习端或 `src/routeTree.gen.ts`。
- About 隐藏占位数字；瓦拉职位为“AIGC 讲师”；联系表单只打开预填 mailto 并使用准确成功文案。
- 所有 P0 页面具备媒体失败、空数据、键盘、ARIA、响应式与 reduced-motion 状态。

---

### Task 1: 内容模型、查询与表单纯函数

**Files:**

- Create: `src/content/staraigc/site.ts`, `team.ts`, `portfolio.ts`, `academy.ts`, `contact.ts`
- Modify: `src/content/staraigc/types.ts`
- Test: `tests/staraigc-content.test.ts`, `tests/staraigc-contact.test.ts`

**Interfaces:** `getTeamMember(id)`, `getPortfolioCase(id)`, `filterPortfolio(category)`, `validateContact(values)`, `buildContactMailto(values)`。

- [ ] 写覆盖数据完整性、未知 ID、四类筛选、培训空态、必填/邮箱校验和 mailto 编码的失败测试。
- [ ] 运行 `pnpm exec tsx --test tests/staraigc-content.test.ts tests/staraigc-contact.test.ts`，确认因模块缺失失败。
- [ ] 最小实现有类型数据与纯函数，并再次运行同一命令至通过。

### Task 2: 公共壳、媒体与交互组件

**Files:**

- Create: `src/components/staraigc/media-frame.tsx`, `portfolio-filter.tsx`, `contact-form.tsx`, `public-page-ui.tsx`
- Modify: `src/components/staraigc/public-page-shell.tsx`, `src/blocks/staraigc/navigation-hero.tsx`, `src/blocks/staraigc/conversion.tsx`, `src/styles/globals.css`
- Test: `tests/staraigc-public-shell.contract.test.mjs`

**Interfaces:** props-only cards/detail metadata/form；公共导航含 about dropdown、移动菜单、侧面板、Escape、焦点返回与滚动锁。

- [ ] 扩展壳契约测试并验证 RED。
- [ ] 实现公共 UI、统一 tokens、媒体 fallback、导航/面板/回顶交互。
- [ ] 运行公共壳与首页契约测试至通过。

### Task 3: About、Team 与 Portfolio

**Files:**

- Create: `src/blocks/staraigc/about-page.tsx`, `team-page.tsx`, `portfolio-page.tsx`, `src/routes/about.tsx`, `src/routes/team/index.tsx`, `src/routes/team/$id.tsx`, `src/routes/portfolio/index.tsx`, `src/routes/portfolio/$id.tsx`
- Test: `tests/staraigc-routes.contract.test.mjs`

**Interfaces:** 动态 loader 使用内容查询并对未知 ID 调用 `notFound()`；详情空字段不渲染空 section。

- [ ] 写路由、动态 404、筛选和可选 section 的失败契约测试。
- [ ] 实现三个页面族及 SEO metadata。
- [ ] 运行内容、路由和壳测试至通过。

### Task 4: Academy 与 Contact

**Files:**

- Create: `src/blocks/staraigc/academy-page.tsx`, `contact-page.tsx`, `src/routes/academy.tsx`, `src/routes/contact.tsx`

**Interfaces:** 课程外链指向 `academy.staraigc.cn/courses/:id`；表单状态为 validating/opening/success/error，失败保留输入并可重试。

- [ ] 扩展路由/交互测试并验证 RED。
- [ ] 实现课程目录、地点与完整联系表单状态。
- [ ] 运行全部自动化测试至通过。

### Task 5: 首页 Hero WebGL 局部挂载与视觉收敛

**Files:**

- Modify: `src/components/visuals/orb-background.tsx`, `src/blocks/staraigc/landing.tsx`, `src/blocks/staraigc/navigation-hero.tsx`, `src/styles/globals.css`
- Test: `src/components/visuals/orb-background.test.ts`, `tests/staraigc-landing.contract.test.mjs`

**Interfaces:** 新增可选局部定位 class/variant，默认 fixed 行为不变；Hero canvas 在内容下方且不遮挡导航/CTA。

- [ ] 先写局部挂载契约失败测试并验证 RED。
- [ ] 最小扩展定位契约并调整 Hero 分层。
- [ ] 运行 WebGL 与首页契约测试至通过。

### Task 6: 全量验证与浏览器验收

**Files:**

- Modify: 仅修复验收中暴露的问题及对应回归测试。

- [ ] 运行 `pnpm exec tsx --test src/components/visuals/orb-background.test.ts tests/*.test.ts tests/*.test.mjs`、`pnpm build`、`pnpm format:check`、`git diff --check`。
- [ ] 启动 `pnpm dev`，逐段对照远端与本地，验证 1440×900、1024×768、390×844。
- [ ] 检查全部路由/404、菜单/tabs/筛选/FAQ/表单、键盘/ARIA、链接、控制台、横向溢出、媒体失败、Canvas 非空像素/运动/reduced-motion。
- [ ] 对每个发现先补失败测试，再修复并复验；保留开发服务器并记录最终 URL。
