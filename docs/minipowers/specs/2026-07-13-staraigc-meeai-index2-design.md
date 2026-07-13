# 星枢 AI 官网首页复刻设计

## 已确认范围

- 以 `https://meeai.mantrakshdevs.com/index2` 为视觉与交互参考。
- 使用 ShipAny TanStack Start、React 19、Tailwind CSS 4 实现首页。
- 主导航固定为：首页、关于、案例、AIGC学院、联系我们。
- 案例页不修改；首页只链接现有 `/portfolio` 地址。
- 官网承担投流落地与课程咨询，所有主要转化按钮统一前往 `/contact`。
- `academy.staraigc.cn` 继续作为已报名学员的登录学习平台。

## 页面结构

首页保留 MEE AI index2 的完整营销节奏：固定玻璃导航、动态渐变首屏、品牌/能力滚动条、四类课程能力、双路径学习场景、学院内容卡、培训收益、信任证明、课程方案、FAQ、强 CTA、页脚。

## 视觉系统

- 背景：`#09060e`，卡片为白色 5% 透明玻璃层。
- 正文：`#d9d9eb`，弱化文字为 55%–65% 白色。
- 主强调：紫色 `#6366f1`；辅助强调：橙色 `#f59e0b`。
- 字体：Plus Jakarta Sans，中文回退到系统无衬线字体。
- 大标题使用 56–80px、斜体局部标题和描边文字。
- 卡片圆角 16–26px，边框 `rgba(255,255,255,.1)`，背景模糊 35px。

## 组件边界

- `navigation-hero.tsx`：固定导航、Hero、能力 Logo marquee。
- `training-showcase.tsx`：课程方向卡和学习路径切换。
- `academy-proof.tsx`：学院内容、培训收益、口碑证明。
- `conversion.tsx`：课程方案、FAQ、CTA、Footer。
- `landing.tsx`：只负责按顺序装配组件。
- `content.ts`：集中维护可替换的中文内容和链接。

## 响应式与交互

- 1200px 以下导航收为移动菜单；移动端仍保留主 CTA。
- 课程卡桌面采用 12 列不对称网格，移动端堆叠。
- 学习路径采用点击切换，300ms 透明度/位移过渡。
- FAQ 使用可展开详情；卡片保留悬停抬升、旋转图标与光晕。
- 滚动动画尊重 `prefers-reduced-motion`。

## 验收

- `node --test tests/staraigc-landing.contract.test.mjs` 通过。
- `pnpm build` 通过。
- 1440px 与 390px 截图完成视觉比对。
