# 公开内容图片渲染契约 v1

> 状态：`FROZEN`

- 目标：首页 Hero 图、社媒账号 logo、站点 logo 三个已由公开 API 返回 `{ id, url }` 的图片字段，在对应 UI 位置真实渲染；有图渲染图片，无图回退到既有占位/静态资源。
- 实现状态：Hero 图、社媒 logo、站点 logo 渲染：`IMPLEMENTED`；契约测试与文档同步：`IMPLEMENTED`。

## 范围 / 边界

### 范围

- 首页 Hero：`/api/public/home-content` 的 `hero.image` 在 `StarHero`（`navigation-hero.tsx`）中渲染；未配置时保持现有光效布局。
- 社媒 logo：`/api/public/social-accounts` 的 `logoImage` 在页脚社交区（`conversion.tsx`）与联系页小红书卡片（`contact-page.tsx`）中渲染；未配置时回退内置图标。
- 站点 logo：`/api/public/site-config` 的 `logoImage` 统一用于官网页头（`navigation-hero.tsx`）、学习中心壳（`learner-shell.tsx`）、登录/注册壳（`auth-shell.tsx`）；加载中或未配置时回退 `/logo.png`。页脚维持现有 `logoImage` 渲染。

### 非目标

- 不改变任何公开 API 字段（三个字段均已返回 `{ id, url } | null`），不新增公开媒体枚举接口。
- 不修改 admin 写接口，不改变 `logoImageAssetId` / `imageAssetId` 保存语义。
- 不重做 Hero 视觉设计，不改变学习中心与登录页布局，仅替换图片来源并保留占位回退。
- 不改变课程封面契约（`course-cover-public-rendering-v1` 已冻结）。
- 图片加载失败时由浏览器回退到占位/静态资源，不引入新的错误状态文案。

## 数据 / 接口

- 三个字段的权威契约见 `docs/backend/API.md`：`hero.image`、`logoImage` 均为 `{ id, url } | null`，只接受 `bucketClass=public-assets`、`status=ready`、未删除图片；`url` 为公开图片地址。
- 前端只消费 `url`；不消费 R2 Key、私有媒体地址或资产内部 ID。
- 回退链：配置缺失、接口未返回或加载中 → 既有占位/静态资源；不因回退产生空白。

## 验收

- [ ] admin 配置首页 Hero 图并发布后，首页首屏显示该图片；未配置时首页视觉与现状一致。
- [ ] Hero 图片容器预留固定宽高比，图片异步加载不引起布局位移（CLS）。
- [ ] admin 为社交账号配置 logo 后，页脚社交区与联系页对应卡片显示该图片；未配置时仍显示原内置图标。
- [ ] admin 配置站点 logo 后，官网页头、学习中心壳、登录/注册壳显示该 logo；加载中或未配置时回退 `/logo.png`；页脚行为不变。
- [ ] 品牌契约测试更新为“运行时 logo 可消费，静态 `/logo.png` 仅作回退”，并断言三个壳与社交/ Hero 渲染。
- [ ] `pnpm check` 与 `pnpm build` 通过。

## 权威实现位置

- Hero 图：`src/blocks/staraigc/navigation-hero.tsx`（`StarHero`）
- 社媒 logo：`src/blocks/staraigc/conversion.tsx`、`src/blocks/staraigc/contact-page.tsx`
- 站点 logo：`src/blocks/staraigc/navigation-hero.tsx`、`src/components/learner/learner-shell.tsx`、`src/components/staraigc/auth-shell.tsx`
- 数据源 hook：`src/lib/staraigc-public-content.ts`（`usePublicSiteConfig` / `usePublicSocialAccounts`）
- 契约测试：`tests/staraigc-branding.contract.test.mjs`、`src/blocks/staraigc/navigation-hero.test.ts`
