# 首页 WebGL 光球背景 Compact Implementation Plan

**Goal:** 仅在 `StarAIGCLanding` 挂载一个固定视口的 `OrbBackground`，使其贯穿首页滚动、离开首页即卸载，并让减少动态模式真正冻结 Shader。

**Files:** 修改 `src/blocks/staraigc/landing.tsx`、`src/components/visuals/orb-background.tsx`、`src/components/visuals/orb-background.test.ts`、`tests/staraigc-landing.contract.test.mjs`；仅在层级验证失败时最小修改 `src/styles/globals.css`。

**Behavior / acceptance criteria:** 首页根容器建立独立堆叠上下文；背景固定为 `z-index: 0` 且不接收指针，导航保持 `z-index: 50`，`main` 位于 `z-index: 10`。保留 Hero 的五个 CSS 光斑。首页只有一个光球实例；滚动到页尾仍存在；`/about`、`/contact` 等路由不加载它。减少动态时 Shader 时间、旋转、星点和指针响应冻结；WebGL 降级和卸载清理保持可用。

**Implementation outline or key signatures:** 在 `landing.tsx` 导入并渲染 `<OrbBackground />`，为根容器与 `main` 添加明确层级。导出纯函数 `advanceOrbTime(current: number, delta: number, reduced: boolean): number`，render loop 使用累计时间设置 `iTime`，替代绝对 `timestamp`。

**Test cases / RED expectation:** 先为首页契约增加 `OrbBackground`、单实例、`isolate`、`z-10` 断言，首次因未装配失败；再测试 `advanceOrbTime` 在正常模式累加、减少动态模式保持不变，首次因导出不存在失败。

**Verification commands and expected result:** `pnpm exec tsx --test src/components/visuals/orb-background.test.ts tests/staraigc-landing.contract.test.mjs` 全通过；`pnpm exec prettier --check` 检查改动文件通过；`pnpm build` 退出码 0；浏览器验证首页滚动、390px、减少动态、其他路由和控制台。

**Risks:** 堆叠层错误可能遮住内容；全视口 DPR Canvas 可能增加 GPU 开销，保持现有实现与参数，不引入新依赖。
