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
- 首页首先建立“立足南京、专注 AI 应用落地”的公司认知；不展开团队、模板来源故事、课程价格或课程 FAQ。
- 首页四项核心业务固定为企业 AI 工作流、企业商业化影像、企业 AI 技能培训、AI 知识学院。
- 实力数据必须有经确认的口径；无有效数据时整段不渲染，不显示占位数字。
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

### Task 5: 首页公司定位、核心业务与 Hero WebGL

**Files:**

- Create: `src/blocks/staraigc/company-sections.tsx`
- Modify: `src/components/visuals/orb-background.tsx`, `src/blocks/staraigc/landing.tsx`, `src/blocks/staraigc/navigation-hero.tsx`, `src/blocks/staraigc/content.ts`, `src/blocks/staraigc/conversion.tsx`, `src/content/staraigc/site.ts`, `src/routes/index.tsx`, `src/styles/globals.css`
- Delete after removing imports: `src/blocks/staraigc/training-showcase.tsx`, `src/blocks/staraigc/academy-proof.tsx`
- Test: `src/components/visuals/orb-background.test.ts`, `tests/staraigc-landing.contract.test.mjs`

**Interfaces:** `companyContent` 承载公司定位与 CTA；`coreBusinesses` 承载四项核心业务；`strengthMetrics` 为 `readonly { value: string; label: string; source: string }[]`；`CompanySections` 组装公司立场、业务、数据与精选案例。Hero canvas 在内容下方且不遮挡导航/CTA。

- [x] 先写首页契约失败测试：断言核心定位、四项业务、案例/CTA，并排除 `CoursePlans`、`TrainingFAQ` 与课程单页文案。
- [x] 将首页重组为“公司定位 → 四大业务 → 实力数据 → 精选案例 → 业务咨询 CTA”，并将 SEO、导航 CTA、页脚统一为公司/业务咨询口径。
- [x] 数据区仅在 `strengthMetrics` 非空时渲染；未经确认的 `4k+ / 91+ / 42+ / 24+` 不上线。
- [x] 保留并收敛 Hero WebGL 局部挂载、响应式导航与 reduced-motion 降级。
- [x] 运行 WebGL、首页契约、公共壳测试、格式检查与生产构建至通过。

### Task 6: 全量验证与浏览器验收

**Files:**

- Modify: 仅修复验收中暴露的问题及对应回归测试。

- [ ] 运行 `pnpm exec tsx --test src/components/visuals/orb-background.test.ts tests/*.test.ts tests/*.test.mjs`、`pnpm build`、`pnpm format:check`、`git diff --check`。
- [ ] 启动 `pnpm dev`，逐段对照远端与本地，验证 1440×900、1024×768、390×844。
- [ ] 检查全部路由/404、菜单/tabs/筛选/FAQ/表单、键盘/ARIA、链接、控制台、横向溢出、媒体失败、Canvas 非空像素/运动/reduced-motion。
- [ ] 对每个发现先补失败测试，再修复并复验；保留开发服务器并记录最终 URL。
