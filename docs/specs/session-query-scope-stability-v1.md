# 会话作用域下的查询缓存稳定性规格 v1

> 状态：`FROZEN`（问题定义与验收已冻结；实现：`IMPLEMENTED`，验收见 §5）
>
> 实施记录：2026-08-17 冻结。来源为本地 dev（vite :3100）Playwright 逐页实测与代码核对，非推测。
>
> 实现记录：2026-08-17 采用「SSR 阶段解析初始身份」方案（分支 `codex/session-query-scope-stability`）；`authQueryScope` 移除 pending 参数（pending 不再是 scope），契约测试与本文档同 commit 同步；验收 e2e `tests/e2e/query-scope-stability.spec.ts`。
>
> 关联规格：`docs/specs/route-navigation-contract-v1.md`（根路由职责）；契约测试 `tests/admin-boundary.test.ts`。

## 1. 目标

消除整页加载时因 `useSession` 从 pending 解析到终态而触发的整棵 React 树重挂载，使挂载型动效每页只播放一次、页面查询不再因重挂载重复请求；同时保持「QueryClient 按认证用户隔离」的既有契约。

## 2. 已确认事实（实测）

### 2.1 根因链路

- `src/routes/__root.tsx` 以 `key={queryScope}` 渲染 `QueryClientProvider`，`queryScope = authQueryScope(session?.user?.id, sessionPending)`（实现见 `src/lib/query-client.ts`）。
- better-auth `useSession` 首屏为 pending → scope `'session-pending'`；`/api/auth/get-session` 返回后翻转为 `'anonymous'`（未登录）或 `'user:<id>'`（已登录）。
- key 变化 → React 卸载并重挂载整棵应用树 → 挂载型 CSS/WebGL 动画全部重播；新 QueryClient 缓存为空，页面查询重跑一轮。

### 2.2 实测数据（2026-08-17，dev，匿名会话）

- 全站 10 个页面（`/`、`/about`、`/contact`、`/portfolio`、`/academy/`、`/team/`、`/blog/`、`/learn/`、`/sign-in`、`/privacy-policy`）整页加载均发生 1 次整树重挂载（body 首节点被替换）。
- 有挂载型动效的页面均可见二次触发：`mee-about-hero-*`、`staraigc-gradient-flow`、`mee-about-cloud-drift` / `drift-x`、`staraigc-cta-edge-halo`、skeleton shimmer、`mee-auth-*` 等。
- `/contact` 页面时钟时序：223ms 首次动画 → 916ms get-session 开始 → 936ms 第一轮 public 查询 → 1204ms get-session 返回 → 1240ms 第二轮 site-config / social-accounts 开始 → 1256ms 整树重挂载 → 1468ms 动画重播。
- SPA 站内跳转（`/` → `/about`）无新增重挂载、无重复请求，动画只播一次：问题只在整页加载 / 刷新出现。
- `StrictMode` 未启用；全站非列表 `key={` 仅根节点一处；root loader 的 server fn 在客户端未重复执行。
- 已登录用户同样受影响（pending → `user:<id>` 翻转路径相同；代码核对，未做登录态实测）。

## 3. 范围 / 边界

范围：

- 根 QueryClient 的 scope 计算与 `key` 语义（`src/routes/__root.tsx`、`src/lib/query-client.ts`）。
- 修复后的全站整页加载行为（动效一次、请求一轮）。

非目标（不在本规格内）：

- 不重构具体动效组件（`Reveal`、FAQ、marquee、orb 等）的动画设计。
- 不改变「真实用户切换时重建 QueryClient 并重挂载」的隔离语义。
- 不引入新的状态管理 / 请求封装 / 依赖。
- 不处理 SPA 站内跳转的既有行为（已正常）。

## 4. 契约

- DECIDED：整页加载时根 `queryScope` 的 key 不得因 session pending→resolved 翻转；首次渲染即持有最终身份（含匿名）。
- DECIDED：真实用户切换（登录、登出、切换账号）仍触发 QueryClient 重建与整树重挂载，保持缓存隔离。
- REQUIRED：`tests/admin-boundary.test.ts` 的隔离语义继续成立；若调整 `authQueryScope` 契约，须在同一 commit 同步测试与本文档。
- REQUIRED：修复后整页加载时挂载型动效每元素只播放一次（hero 标题/眉标、gradient-flow、drift、cta-halo、skeleton shimmer、`mee-auth-*` 等）。
- REQUIRED：修复后整页加载时页面查询（site-config、social-accounts、home-content、brands、portfolio、team、courses、runtime-config 等）不再出现 get-session 解析后启动的第二轮请求。
- REQUIRED：SSR 首屏与客户端 hydration 一致，不引入 hydration mismatch。
- 实现方向（已定案）：root loader 在 SSR 阶段通过服务端 session 校验解析初始用户身份（`getInitialSessionUserId` server fn → `getSessionUserId(request)`），RootComponent 在 `useSession` pending 期间使用该初始身份计算 scope，首屏即持有最终身份。
- `authQueryScope` 契约调整：移除 `sessionPending` 参数，scope 纯由身份派生（`'anonymous' | 'user:<id>'`）。`tests/admin-boundary.test.ts` 与本文档已同 commit 同步。真实用户切换仍走 scope 变化 → `key={queryScope}` 重建 + 整树重挂载。
- 退化路径（接受项）：
  - 服务端 session 解析异常（`getAuthConfigs()` / `api.getSession()` 抛错）时 handler 捕获并返回 `null`，已登录用户首屏回退 `'anonymous'`，随后仍可能翻转一次——行为与修复前一致，仅在该异常路径出现；
  - 客户端 `get-session` 瞬时失败（better-auth 首请求失败即 `isPending:false`、`data:null`、无自动重试）同样会使 scope 从 SSR 身份翻到 `'anonymous'` 并重挂载一次，与修复前一致（非回归）；不做「失败时继续信任初始身份」的兜底，避免登出后身份失真。

## 5. 验收（可验证条目）

- 自动化断言（整页加载后）：
  1. body 首节点全程不被替换（无整树重挂载）；
  2. 挂载型动画类（如 `.mee-about-hero-title-reveal`）的 `animationstart` 每元素只触发 1 次；
  3. get-session 返回前后，public 查询接口不出现第二波启动。
- 回归：`pnpm check` 通过；`tests/admin-boundary.test.ts` 通过（含契约同步后的版本）。
- 抽样：`/`、`/about`、`/contact`、`/portfolio`、`/academy/`、`/learn`、`/sign-in` 整页加载无二次动效；SPA 跳转行为不回归。
- 边界：已登录会话整页加载同样无二次重挂载（登录态验收）。

## 6. 来源与核对

- 2026-08-17 本地 dev（vite :3100）Playwright 逐页实测。
- 文件核对：`src/routes/__root.tsx`、`src/lib/query-client.ts`、`tests/admin-boundary.test.ts`。
- 实现核对（2026-08-17）：`src/routes/__root.tsx`（`getInitialSessionUserId` + loader + RootComponent）、`src/lib/query-client.ts`（`authQueryScope(userId)`）、`src/core/auth/session.ts`（`getSessionUserId`）、`tests/admin-boundary.test.ts`、`tests/e2e/query-scope-stability.spec.ts`。
