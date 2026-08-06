# 路由与跳转契约 v1

> 状态：`FROZEN`（路由层级、认证、授权与跳转原则已冻结；学院详情最终边界仍为 `OPEN DECISION`）
>
> 适用范围：公共站点、学院、学习区、设置页、管理后台及登录回跳。

## 目标

从用户视角建立稳定、可预测、无多余跳转的路由体系：用户访问一个合法 URL 时直接看到该 URL 对应的页面；需要登录时只发生一次登录跳转，登录后回到原始目标；无权限、资源不存在和业务暂无数据必须显示不同结果。

## 当前已确认事实

- `src/routes/__root.tsx` 是全局 provider/root outlet，不承担角色首页跳转。
- `/admin` 使用 `src/routes/admin/route.tsx` 作为布局路由，并通过 `<Outlet />` 渲染子页面。
- `/learn` 使用 `src/routes/learn/route.tsx` 作为学习区布局路由，并通过 `<Outlet />` 渲染子页面。
- `/settings` 使用 `src/routes/settings/route.tsx` 作为布局路由，并通过 `<Outlet />` 渲染子页面。
- `src/routes/academy.tsx` 是学院父级布局，通过 `<Outlet />` 渲染当前子路由。
- `src/routes/academy/index.tsx` 渲染学院目录，`src/routes/academy/$courseId.tsx` 渲染课程详情；父级不会覆盖子级内容。
- `/settings` 是 `/settings/profile` 的兼容入口；应用内设置导航已直接指向 canonical 页面。
- 管理后台头像菜单的“个人资料”入口直接在当前标签页打开 `/settings/profile`；浏览器返回可回到原后台页面，不创建新标签页。
- 未登录访问受保护页面时，当前通过 `callbackUrl` 记录内部目标并跳转 `/sign-in`。
- 登录页同时处理协议/认证流程的 `redirect` 和站内页面回跳的 `callbackUrl`；两者语义不同，不得混用。
- 管理员后台 footer 当前在同一标签页打开 `/`。这属于链接行为，不是路由重定向。

## 冻结的路由契约

### 公共与角色入口

| 路径         | 身份要求   | canonical 行为                     | 失败行为                                      |
| ------------ | ---------- | ---------------------------------- | --------------------------------------------- |
| `/`          | 无         | 稳定显示公共首页，不按角色自动跳转 | 无                                            |
| `/about`     | 无         | 直接显示关于页                     | 404 页面                                      |
| `/portfolio` | 无         | 直接显示作品页                     | 404 页面                                      |
| `/contact`   | 无         | 直接显示联系页                     | 404 页面                                      |
| `/academy`   | 无         | 直接显示学院目录                   | 404 页面                                      |
| `/learn`     | 登录       | 登录后直接进入学习区默认页         | 未登录转登录页并保留目标                      |
| `/admin`     | 管理员权限 | 登录后直接进入管理后台默认页       | 未登录转登录页；已登录但无权限转 `/forbidden` |

`/` 不得因为当前用户是管理员或学习者而自动跳转到 `/admin` 或 `/learn`。登录页在没有有效 `callbackUrl` 时，才按角色选择默认工作区。

### 学院父子路由

`/academy` 必须是可承载子路由的父级布局，目录必须位于 `src/routes/academy/index.tsx`，详情必须位于 `src/routes/academy/$courseId.tsx`。父级不得直接覆盖子级页面；父级若包含共享壳层，必须通过 `<Outlet />` 渲染当前子页面。

课程详情的最终边界是 `OPEN DECISION`：

- 方案 A：详情留在站内 `/academy/:courseId`。选定后，该路径必须渲染详情内容、加载态、错误态、返回目录入口和课程不存在态。
- 方案 B：学院详情统一跳转外部 `academy.staraigc.cn`。选定后，站内不得保留一个看似可用但实际显示目录的详情页面，外部跳转必须由明确的链接行为触发并保留可回到本站的入口。

在产品冻结 A 或 B 之前，开发者不得声称学院详情链路已完成；但无论选 A 还是 B，都必须消除“URL 是详情、内容却是目录”的状态。

### 设置页

- `/settings/profile` 是个人设置的唯一 canonical URL。
- `/settings/tickets` 是工单设置的 canonical URL。
- `/settings` 仅作为兼容入口，执行一次性、可预测的重定向到 `/settings/profile`。
- 所有应用内导航、按钮和菜单必须直接指向 `/settings/profile` 或 `/settings/tickets`，不得故意经过 `/settings`。
- 管理后台头像菜单的“个人资料”入口必须在当前标签页打开 `/settings/profile`，并保留返回后台页面的历史记录。

### 认证回跳

认证跳转必须遵循以下顺序：

1. 先处理 URL canonicalization，例如 `/settings` 到 `/settings/profile`。
2. 访问受保护路由且未登录时，跳转到 `/sign-in?callbackUrl=<原始 canonical 站内路径>`。
3. 登录成功后，若 `callbackUrl` 是合法的同站相对路径且用户有权限，直接回到该路径。
4. `callbackUrl` 缺失、非法、指向认证页或用户无权访问时，按身份回到默认工作区：管理员 `/admin`，学习者 `/learn`。
5. 协议认证流程的 `redirect` 只用于认证协议语义；站内页面回跳只使用 `callbackUrl`。

`callbackUrl` 必须拒绝外部 origin、协议相对 URL、认证页循环和无法解析的值。不得通过 callback 参数形成开放重定向。

### 授权、404 与业务空状态

以下状态必须分开处理：

- 未登录：去 `/sign-in`，成功后回原目标。
- 已登录但无权限：去 `/forbidden`，显示无权限原因和返回可访问工作区的操作。
- 路由或课程不存在：显示 404/资源不存在页面，不跳登录页，不回首页。
- 资源存在但暂无课程、暂无工单等：显示业务空状态，不伪装成 404，也不触发重定向。

`/forbidden` 是统一授权失败入口，已提供无权限说明和返回学习中心/首页操作；禁止同时引入第二个授权失败入口。

### 首页链接行为

后台“首页”默认应在当前标签页打开 `/`，因为它是同一产品的公共首页。若产品明确保留新标签页，链接文案必须表达“打开官网”或等价含义，并让新标签页行为可预期；不得把新标签页误解为路由重定向。

## 非目标

- 不引入新的全局状态管理、通用路由抽象或第二套 redirect helper。
- 不重写现有认证协议、数据库模型或 API 契约。
- 不将 `/learn` 的学习内容与公共 `/academy` 目录合并。
- 不通过全局 middleware 对所有路径做角色重定向。
- 不顺带修改与路由问题无关的管理后台表单、测试或文档删除改动。

## 权威引用

- 公共页面与学院数据边界：`docs/FRONTEND.md`。
- 学院详情外部/站内边界待决记录：`docs/dashboard/BACKEND-BLOCKERS.md`、`docs/dashboard/README.md`。
- 已知学院详情显示目录问题：`docs/CLIENT-DELIVERY-FUNCTION-CATALOG.md`。
- 实际路由实现：`src/routes/`、`src/components/app-layout.tsx`、`src/components/learner/learner-shell.tsx`。

## 实现状态

- `/admin`、`/learn`、`/settings` 布局使用 `<Outlet />`：`IMPLEMENTED`。
- `/academy/:courseId` 的详情路由声明和正确的父子渲染关系：`VERIFIED`。
- `/settings/profile` canonical 入口和应用内直接导航：`VERIFIED`。
- 安全的 `callbackUrl` 校验：`IMPLEMENTED`；统一认证回跳验收：`PLANNED`。
- `/forbidden` 独立授权失败体验：`VERIFIED`；入口权限和页面权限均使用该出口。
- 后台首页链接当前标签页行为：`VERIFIED`。
- 后台头像菜单个人资料入口当前标签页行为：`VERIFIED`。
- 学院详情采用站内方案 A 或外部方案 B：`OPEN DECISION`。

## 验收标准

实现后必须用浏览器 E2E 验证以下场景，并记录最终 URL、页面关键标题/内容及控制台错误：

1. 直接访问 `/`，URL 保持 `/`，不因登录身份跳到工作区。
2. 未登录直接访问 `/settings/profile`、`/learn/access`、`/admin`，每个场景最多一次跳到 `/sign-in`；完成登录后回到原始 canonical 目标。
3. 访问 `/settings` 只跳一次到 `/settings/profile`；从个人头像、学习区导航、设置菜单进入个人设置时直接落到 `/settings/profile`；后台头像菜单的“个人资料”在当前标签页打开，且浏览器返回回到后台原页面。
4. 从 `/academy` 点击课程，若选 A，详情 URL 显示详情内容而不是目录；刷新详情页结果不变；不存在的 `courseId` 显示资源不存在态。若选 B，点击行为明确进入外部详情地址且不存在站内伪详情页面。
5. `/academy` 目录、`/learn` 学习区和 `/admin` 后台互不覆盖内容；布局子路由刷新后仍正确渲染。
6. 已登录但无管理权限访问 `/admin` 时显示授权失败页，不跳 `/sign-in`，不静默跳 `/learn`。
7. 外部 `callbackUrl`、认证页 callback、非法 URL 均被拒绝，并回到安全默认页。
8. 后台首页链接的标签页行为与文案一致。
9. 浏览器控制台无新增未处理异常；无重复导航循环；无不必要的中间 URL。

## 后续实现 Prompt

请在本项目中实现 `docs/specs/route-navigation-contract-v1.md`，修复路由层级和跳转体验问题。

执行约束：

1. 先读取本 SPEC、`AGENTS.md` 及相关现有路由实现；实现必须在新的 Git worktree 中进行，分支使用 `codex/route-navigation-v1` 或等价 `codex/` 前缀。不得直接修改主工作树，也不得覆盖已有用户改动。
2. 先确认学院详情采用方案 A（站内 `/academy/:courseId`）还是方案 B（外部学院域名）。若没有明确产品决定，停止在该边界上扩展实现，并报告阻塞点；无论如何先修复父子路由覆盖问题。
3. 按当前项目已有 TanStack 路由范式，将学院目录放入 `src/routes/academy/index.tsx`，让 `src/routes/academy.tsx` 成为带 `<Outlet />` 的父级布局，并确保 `$courseId` 子路由可直接访问、刷新和返回。
4. 将应用内设置导航统一指向 `/settings/profile` 或 `/settings/tickets`，保留 `/settings` 作为兼容重定向。
5. 检查并最小化认证跳转：canonicalize 在前，未登录只跳登录页一次，登录后安全地回到原目标；保持协议 `redirect` 与站内 `callbackUrl` 的语义分离，不新建第二套跳转框架。
6. 将已登录无权限与未登录分开。优先复用现有授权失败页面；没有等价页面时新增 `/forbidden`，禁止把权限失败静默导向 `/learn`。
7. 检查后台“首页”链接，确保标签页行为与产品文案一致；没有明确保留新标签页的理由时改为当前标签页。
8. 不修改与本任务无关的业务模块、数据库、API、管理后台表单和既有用户 diff。每个行为变更补充最小必要的路由/E2E 测试。
9. 使用项目既有命令验证：`pnpm check`；发布相关改动再运行 `pnpm verify`。至少执行学院详情、设置 canonicalization、认证 callback、权限失败和根路由的浏览器 E2E。报告控制台错误、最终 URL 和是否出现多余跳转。
10. 完成前运行 `git diff --check`，核对 worktree 只包含本任务变更，并把代码状态和本 SPEC 中的 `IMPLEMENTED`/`VERIFIED` 状态同步到同一提交。

交付内容：变更文件清单、路由决策（A/B）、跳转前后 URL 对照、E2E 命令与结果、未解决风险，以及 worktree 分支名。不要把未验证的行为标记为 `VERIFIED`。
