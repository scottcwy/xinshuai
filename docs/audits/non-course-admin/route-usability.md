# 非课程 Admin 路由局部可用性审计

## 审计边界

- 工作树：`/Users/macbookpro/Documents/星枢AI/.worktrees/admin-route-usability`
- 分支：`codex/admin-route-usability`
- 基线：`3c7c27d74df2af379dcc7d43bb8a87a18bf47128`
- 范围：非课程 Admin 路由的局部状态、路由匹配和窄屏可用性。
- 明确未修改：课程相关路由/API、课程相关模块、共享 `AppLayout`、`AdminState`、`DataTable`、数据库 Schema/迁移、依赖文件。

本次浏览器检查使用独立端口 `4173` 和独立 SQLite `data/admin-route-usability.db`，未连接或写入生产数据。无真实生产登录环境，因此权限矩阵只记录可由代码和本地状态证明的内容，不把未验证的 forbidden、read-only 或 mutation pending 状态写成已通过。

## 路由与状态记录

### `/admin`

- 未登录访问：先出现 Admin shell loading，随后跳转到 `/sign-in?callbackUrl=%2Fadmin`。
- 本地状态采样记录了 `资源不存在` 和 `存储摘要加载失败`，说明错误/空数据文案可见且没有形成外层水平溢出。
- 未建立真实管理员会话，未声称该路由的真实角色 forbidden 状态已验证。

### `/admin/media-tasks`

- 空闲状态：未输入任务 ID 时不显示任务查询 loading；查询表单和错误容器可见。
- 修复后，只有提交了任务 ID 且查询处于 pending 时才显示 skeleton loading。
- 查询按钮在 390px viewport 实测高度 `44px`，在 768px、1385px viewport 为 `32px`；窄屏满足主要触控目标，宽屏保持现有尺寸。
- `AdminErrorState`、冲突重载、只读提示和重试 mutation 的 pending 文案仍由该路由现有局部逻辑控制。本次没有真实登录/权限矩阵，未声称 read-only、forbidden、真实 mutation pending 或后端错误已完成端到端验证。

### `/admin/users` 与 `/admin/users/:userId`

- 用户列表改为 `src/routes/admin/users/index.tsx`，与 `$userId.tsx` 成为 sibling route；详情链接现在会进入详情路由，而不是继续渲染列表。
- 使用本地独立状态检查了用户详情 URL；三个 viewport 均无外层水平溢出。
- 列表的 loading、empty、error 由现有 `DataTable` props 和路由局部数据状态连接；由于没有真实管理员登录和可控后端错误注入，本次未把这些状态宣称为真实会话证据。

## Viewport 检查记录

下表为最后一轮浏览器 DOM 采样。`clientWidth/documentWidth` 相同表示没有检测到外层水平溢出；`busyStatusCount` 为页面中可见 busy 状态元素计数。

| 路由                           | viewport | client/document width | busy 状态 | 其他记录                          |
| ------------------------------ | -------: | --------------------: | --------: | --------------------------------- |
| `/admin`                       |  390x844 |               390/390 |         0 | `资源不存在`、`存储摘要加载失败`  |
| `/admin/media-tasks`           |  390x844 |               390/390 |         0 | 查询按钮 44px；空闲状态无 loading |
| `/admin/users/<local-user-id>` |  390x844 |               390/390 |         0 | 详情路由可渲染                    |
| `/admin`                       | 768x1024 |               768/768 |         0 | `资源不存在`、`存储摘要加载失败`  |
| `/admin/media-tasks`           | 768x1024 |               768/768 |         0 | 查询按钮 32px                     |
| `/admin/users/<local-user-id>` | 768x1024 |               768/768 |         0 | 详情路由可渲染                    |
| `/admin`                       | 1385x840 |             1385/1385 |         0 | `资源不存在`、`存储摘要加载失败`  |
| `/admin/media-tasks`           | 1385x840 |             1385/1385 |         0 | 查询按钮 32px                     |
| `/admin/users/<local-user-id>` | 1385x840 |             1385/1385 |         0 | 详情路由可渲染                    |

表格、弹窗、表单标签、焦点和错误提示的检查以现有路由局部 markup/ARIA 连接为限；本轮没有修改共享表格、弹窗或布局实现。真实键盘遍历、屏幕阅读器和权限态 mutation 的证据仍缺失，见下节。

## 实施的局部修复

- `src/routes/admin/media-tasks.tsx`
  - 将任务查询 pending loading 限定为已有 `jobId` 的查询，消除初始空闲态误报 loading。
  - 查询按钮在窄屏增加 `min-h-11`，并保留 `sm:min-h-8` 的桌面尺寸。
- `src/routes/admin/users/index.tsx`
  - 将用户列表放入 index sibling route，修复用户列表链接到详情 URL 后仍渲染列表的问题。
  - 同步修正 `-identity-types` 的相对导入路径。
- `tests/admin-route-usability.test.ts`
  - 增加媒体任务 idle/loading 边界、窄屏触控尺寸和用户列表/详情 sibling route 的回归检查。
- `tests/admin-query-state.test.ts`、`tests/admin-rbac-contract.test.ts`、`tests/admin-users-contract.test.ts`
  - 将用户列表契约读取路径同步到新的 `users/index.tsx`，避免路由文件重排后的 ENOENT。

## 缺失证据与未实施问题

- 没有真实管理员登录、可切换角色或受控权限响应，无法证明所有非课程路由的 forbidden、read-only、mutation pending 和登录后重定向行为；这些状态未实施猜测性修复。
- 没有修改 `AppLayout`、`AdminState`、`DataTable` 或课程边界代码。若后续发现共享组件在课程页面或多个 Admin 路由中的问题，应另行分配跨边界审计，不在本候选分支处理。
- 没有真实生产数据、生产任务 ID 或生产用户数据证据；本报告中的用户详情检查仅代表隔离本地状态。

## 验证记录

基线按用户要求的顺序执行并通过：

- `rtk pnpm install --frozen-lockfile`：退出码 `0`。
- `rtk pnpm exec vite build`：退出码 `0`。
- `rtk pnpm typecheck`：退出码 `0`。
- `rtk pnpm exec tsx --test 'tests/admin*.test.ts'`：`218/218` 通过，退出码 `0`。
- `rtk git diff --check`：退出码 `0`。

Node 为 `v24.6.0`；项目 engines 声明 `>=22.12.0 <23`，因此上述验证存在 Node 版本超出项目声明范围的警告。

提交前最终验证：

- `rtk git diff --check`：退出码 `0`。
- `rtk pnpm typecheck`：退出码 `0`，`TypeScript: No errors found`。
- `rtk pnpm exec tsx --test tests/admin-route-usability.test.ts`：`3/3` 通过，退出码 `0`。
- `rtk pnpm exec tsx --test 'tests/admin*.test.ts'`：`221/221` 通过，退出码 `0`；其中基线原有 `218` 项，加本次新增 `3` 项。
- `rtk pnpm exec vite build`：退出码 `0`，Vite 完成生产构建并生成既有 `.output` 构建产物。

收尾过程中首次在路由重排后运行全量测试时为 `214/221`，7 项因契约测试仍读取已删除的 `src/routes/admin/users.tsx` 而报 `ENOENT`；同步三个契约测试文件到 `src/routes/admin/users/index.tsx` 后，按上述最终命令重跑为 `221/221`。这不是基线失败；基线 218/218 已通过。
