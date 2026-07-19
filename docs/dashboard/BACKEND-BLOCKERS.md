# Dashboard 后端阻塞清单

> 该清单只记录前端已按冻结契约预留的适配点，不是新的 API 契约。接口路径、字段、错误码以 `docs/backend/API.md` 为准。

## 已完成的前端切片

- Dashboard 外壳：统一局部 Skeleton、空数据、401/403/404/409/失败状态；入口、菜单和页面边界按具体权限码 fail-closed，未知子路由不再渲染旧页面；已注册的契约阻塞路由保留各自工作流和高风险操作壳。
- 失败状态文案：网络请求错误统一使用中文重试提示，后端已知业务 message 原样保留。
- DataTable 基础：服务端分页越界回退、保留旧数据的刷新提示、刷新/分页重复操作禁用、已知列偏好容错、动态列读取签名保护和表格内紧凑错误态；移动端分页触控目标扩大、真实列表提供页面级表格名称，而桌面密度保持不变。
- Sidebar 移动交互：内部链接跳转后自动关闭抽屉，当前路由高亮、展开状态持久化和 `aria` 关系保持不变。
- 用户与课程只读体验：用户身份字段、课程列表和课程详情的冻结字段已接入 Query、分页、刷新、列偏好和响应式表格；未冻结的角色、结构编排和发布写入仍保持禁用。
- RBAC 页面壳：角色 CRUD 和只读权限注册表使用冻结路径；删除角色和权限变更保留当前密码、高风险对象与冲突重载；角色已有 `permissionIds` 未确认前不渲染勾选结果。
- 审计日志：`GET /api/admin/audit-logs` 已接入分页、`action`、`resourceType`、`resourceId`、`actorId`、`from`、`to` 白名单筛选；`GET /api/admin/exports/audit-logs.csv` 已接入当前筛选导出、固定字段确认和非 envelope 下载错误态；时间范围提交前校验，导出失败显示操作错误并保留当前筛选。
- 系统告警：`GET /api/admin/alerts` 已接入 `status`、`severity`、`type`、`from`、`to` 白名单筛选；`POST /api/admin/alerts/:alertId/resolve` 已接入确认弹窗、重复提交禁用、成功刷新和 409 冲突重载；时间范围提交前校验，解决失败显示操作错误并保留告警对象。
- 课程访问资格：已接入受限课程选择、`GET /api/admin/courses/:courseId/access-grants` 分页流水、人工赠送和 `POST /api/admin/access-grants/:grantId/revoke`；撤销弹窗展示目标与后果并要求当次当前密码，写入失败保留表单，`409 ACCESS_GRANT_STATE_CONFLICT` 支持重新加载。
- 线下课程订单：已接入 `GET/POST /api/admin/course-orders` 和确认收款、取消、整单退款；创建固定产生 `pending`，确认与退款要求当次当前密码，页面展示订单资格关联并在 409 时支持重载。

## 当前阻塞

| 页面/能力                      | 前端适配点                                                                 | 缺少的后端事实                                                                                            | 当前 UI 行为                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard 入口权限             | `/api/admin/me/permissions`                                                | 当前用户实际 `permissions: string[]`、admin/teacher 角色与课程对象范围                                    | 全局入口和后台壳均按 `admin.access` fail-closed；端点缺失时显示契约阻塞，不把普通 User 当空数据                                                                                    |
| 其他导航权限码映射             | `src/routes/admin/route.tsx` 子导航权限过滤                                | `docs/backend/API.md` 未冻结案例、团队、品牌、社交账号、存储和设置页面的正式权限码与旧 `admin.*` 映射表   | 未冻结资源从主导航隐藏；已注册直接 URL 进入页面自身的契约工作流壳，不伪装成 403 或猜码替换                                                                                         |
| 用户与角色字段                 | `/api/admin/users*`、`/api/admin/users/:userId/roles`、`/api/admin/roles*` | 用户 `status/roles/tags`、角色既有 `permissionIds`、权限列表 `id` 及高风险写请求的 `currentPassword` 字段 | 用户列表只读身份字段；未冻结字段不渲染，角色权限对话框不展示未经确认的未选中结果，只显示契约阻塞并禁用写入，字段完整后再开放写入                                                   |
| 角色既有权限读取               | 冻结接口仅列出 `PUT /api/admin/roles/:roleId/permissions`                  | 当前角色已分配的 `permissionIds` 读取接口/字段未列入 `docs/backend/API.md`                                | 权限注册表正常只读展示；角色权限勾选和保存保持禁用，不调用未冻结 GET                                                                                                               |
| 概览                           | `/api/admin/dashboard/overview`                                            | 待批改、留言、媒体任务、告警、课程、学员、订单、三 Bucket 容量摘要字段                                    | 显示局部指标卡和契约字段，不填充旧用户/角色统计                                                                                                                                    |
| `site-config` / `home-content` | `/api/admin/site-content/:key` 全套操作                                    | 固定 Schema、版本字段、发布/回滚返回值和 `VERSION_CONFLICT` data                                          | 真实 GET 查询 + 局部 loading/401/403/404/409/失败态；404 显示资源不存在并允许重新加载，成功显示“接口已连接/字段契约待接入”和五步工作流状态，草稿/预览/发布/版本/回滚操作保持未启用 |
| 案例/团队/品牌/社交账号        | `/api/admin/{resource}`                                                    | 具体 resource 名称、分页字段和结构化 Schema                                                               | 显示结构化字段、排序/显隐、软删除等工作流阶段；所有阶段保持契约阻塞，不猜路径                                                                                                      |
| 商务留言                       | `/api/admin/inquiries`                                                     | 分页筛选白名单、`is_read` 写入字段和软删除冲突语义                                                        | 真实 Query 入口 + 查询筛选、标记已读、软删除工作流阶段；暂不写临时表单                                                                                                             |
| 课程运营                       | `/api/admin/courses*`、chapters、lessons、assignments、teachers            | 后端已冻结结构字段和发布校验；前端章节、小节、作业、教师绑定和发布写入尚未接入                            | 课程列表与详情固定字段已接入；结构编排和发布按钮继续保持不可用，直到前端完成真实 Query/Form 联调                                                                                   |
| 提交/进度                      | `/api/admin/assignments/:assignmentId/submissions`、reviews                | 课程筛选/状态筛选及进度列表 endpoint 尚未完整定义                                                         | 显示提交列表、提交版本、批改历史和进度阶段；需要对象 ID 的数据保持契约阻塞                                                                                                         |
| 媒体/容量/运维                 | media-assets、media-jobs、alerts、audit-logs、exports                      | 媒体上传/列表/任务字段、三 Bucket 容量 endpoint；审计和告警字段已冻结并完成前端接入                       | 审计查询、当前筛选 CSV 和告警读取/解决已完成；媒体资产、媒体任务和容量显示对应阶段并保持契约状态                                                                                   |
| 服务配置                       | 后端 API 文档未列出 Dashboard 配置 endpoint                                | 固定配置 Schema、脱敏规则、写审计字段                                                                     | 显示脱敏读取、固定 Schema 写入、审计记录阶段；不再从前端导入 `src/modules/*`                                                                                                       |

## 联调规则

- 不添加永久 mock、fixture 或第二套请求层。
- API 可用后删除对应契约阻塞分支，接入真实字段和 TanStack Query invalidate。
- 后端返回 `401/403/409` 时，前端分别显示重新登录、无权访问和冲突重载；403 不转为空状态。
- 未冻结 endpoint 的稳定错误码不在前端猜测；页面只展示已知 HTTP 状态，并标记稳定错误码待契约冻结。
- 高风险写操作在 API 明确密码字段和错误码前，不实现“看起来可用”的确认/退款/回滚按钮。

## 当前验收证据

- Dashboard 相关目标测试：101/101 通过；`pnpm exec tsc --noEmit`、`pnpm run build`、Prettier 和 `git diff --check` 通过。
- 浏览器未登录检查：`1440x900` 和 `390x844` 访问 `/admin`、`/admin/site-config` 均保留 callback URL；页面无横向溢出，控件溢出数为 0。
- 仍未完成：管理员/teacher 成功会话下的真实菜单、成功列表、403、409 和课程对象范围联调；原因是 `/api/admin/me/permissions` 及对应字段尚未进入冻结 API 契约。
