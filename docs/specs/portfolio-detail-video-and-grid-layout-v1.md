# 公开案例视频前置与案例/课程二行三列布局 v1

> 状态：`FROZEN`

- 目标：把公开案例详情页顶部的大封面改为视频播放器（无视频保留封面兜底），并将案例列表页（`/portfolio`）与学院页（`/academy`）课程区统一为 2 行 × 3 列、每页 6 项的展示效果，视觉风格不做重设计。
- 实现状态：`PLANNED`（尚未实现；本契约冻结后按此实现并同步状态）。

## 范围 / 边界

### 范围

- 案例详情页（`/portfolio/:caseId`）顶部封面位：有视频的案例渲染视频播放器，无视频的案例保留封面（含现有占位回退）。
- 案例详情页删除重复的「案例视频」小节，避免同一页面出现两个播放器。
- 案例列表页（`/portfolio`）：移除首项 `is-wide` 通栏行为，桌面统一 3 列（2 行 × 6 个/页），每页 6 个 + 分页保持不变（`PORTFOLIO_PAGE_SIZE = 6`）。
- 案例列表页卡片封面保留，分类筛选保留。
- 学院页（`/academy`）「进入学习中心」下方的课程列表：3 列 × 2 行、每页 6 门，使用既有服务端分页接口 `GET /api/public/courses?page=&pageSize=`，不新增接口。
- 播放器行为：不自动播放；就位后显示居中大播放按钮，用户点击后播放；播放中隐藏按钮，暂停后重新显示；保留原生控制条。
- 响应式：案例网格 `≤991px` 为 2 列、`≤767px` 为 1 列；课程区沿用现有响应式（`≤991px` 2 列、`≤767px` 1 列）。

### 非目标

- 不改名：页面大标题「浮光TV 精选案例」、导航「TV/浮光TV」、SEO 标题、footer、后台默认站点内容全部保持现状。
- 不修改首页精选案例区块（`FeaturedCasesSection`）的卡片视觉或交互。
- 不修改登录后学员端 `/learn`（「我的学习」）布局。
- 不修改 HLS 播放、playback-token 授权、媒体字段等后端契约。
- 不修改案例/课程数据模型与公开接口字段。
- 不引入新的播放器库或状态管理方案。
- 不重设计案例卡片与课程卡片的视觉样式。

## 数据 / 接口

- 无新增接口、无字段变更。
- 案例详情依赖既有 `hasVideo` 字段决定顶部渲染播放器或封面；无 `coverImage` 时沿用现有占位回退。
- 课程分页复用既有 `GET /api/public/courses` 的分页参数（`page`、`pageSize`），页大小取 6。
- 权威接口字段清单以 `docs/backend/API.md` 为准。

## 验收

- [ ] `/portfolio` 桌面端每页 6 个案例呈现 3 列 × 2 行，无首项通栏；仅 1 个案例时占 1 格，分页与空态正常。
- [ ] 平板 `≤991px` 案例网格为 2 列，移动端 `≤767px` 为 1 列。
- [ ] 有视频的案例详情页顶部为视频播放器（无大封面）；无视频的案例详情页顶部为封面/占位。
- [ ] 详情页不存在重复的「案例视频」小节。
- [ ] 播放器不自动播放，就位后显示大播放按钮，点击开始播放，播放中隐藏、暂停后重现，原生控制条可用。
- [ ] `/academy` 课程区每页 6 门（3 列 × 2 行），分页可用，课程卡视觉与现有一致。
- [ ] 「浮光TV」命名（页面标题、导航、SEO、footer、后台默认内容）保持不变。
- [ ] `pnpm check` 与 `pnpm build` 通过；`tests/e2e/route-navigation.spec.ts`、`tests/e2e/prod-readiness-issue-fixes.spec.ts` 通过。

## 权威实现位置

- 案例详情页与列表页：`src/blocks/staraigc/portfolio-page.tsx`
- 案例播放器：`src/components/staraigc/portfolio-video.tsx`
- 案例列表：`src/components/staraigc/portfolio-list.tsx`
- 学院页课程区：`src/blocks/staraigc/academy-page.tsx`
- 样式：`src/styles/globals.css`
