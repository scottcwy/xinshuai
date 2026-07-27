# Dashboard 后端阻塞清单

> 该清单只记录前端已按冻结契约预留的适配点，不是新的 API 契约。接口路径、字段、错误码以 `docs/backend/API.md` 为准。

本文是 Dashboard 和学员前端唯一动态阻塞台账。稳定架构与工作流只写在 [`README.md`](./README.md)，不得在两处复制完成度快照。

## 发布阻断

除非另有说明，以下每项状态均为 `REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER`：

| 能力             | 缺口                                                                                             | 解除条件                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| 教师作业对象权限 | `GET/POST /api/admin/assignments` 只检查全局权限，未强制 `course_teacher` 范围                   | 服务查询与创建绑定具体课程，并补充教师跨课程拒绝测试                             |
| 已发布课程维护   | PATCH 课程、新增结构或替换教师会直接影响线上记录；缺少草稿版本、下架和再次发布生命周期           | 冻结并实现版本/下架契约，公开和学员读取只消费已发布版本                          |
| 课程变更审计     | 课程更新、软删除、章节/小节创建和教师整体替换未完整写审计                                        | 所有安全规范要求的课程变更在同一事务中写审计                                     |
| 学员资格筛选     | `/api/me/course-access-grants` 不支持 `courseId` 白名单筛选                                      | 服务端同时按当前 `userId` 和可选 `courseId` 过滤并通过契约测试                   |
| 学员批改历史     | `/api/me/submissions/:submissionId/reviews` 不存在                                               | 实现仅提交所有者可读的分页历史和历史资格语义                                     |
| 提交附件事务     | 新建 submission 未拒绝重复附件，未强制最多 5 个/总计 200 MB，也未在绑定后清除 `pendingExpiresAt` | 在同一事务校验并绑定附件、清除 pending 到期时间，补充失败回滚测试                |
| Playback 日志    | 生产 Web、反向代理和 CDN 尚未证明会脱敏 manifest 路径中的 token                                  | access log 统一输出 `/api/me/playback/[REDACTED]/manifest.m3u8` 并完成生产 smoke |
| 学员前端         | `/learn` 路由、课程详情和小节学习页尚未实现                                                      | 按 `spec/learner-academy.md` 完成 P0 路径及相关契约测试                          |
| 官网课程发布闭环 | 后台发布不会更新当前静态 `/academy` 卡片；公开课程 summary 也缺少现有卡片所需字段                | 先冻结官网目录和 CTA 边界，再实现无 N+1 的公开 summary 或明确保留静态外链        |
| Learning Status  | 首页请求不存在的 `/api/config/public` 并回退到静态 `1284/3672`                                   | 实现并冻结真实公开数据源，或从发布版本移除不可信数字                             |

以下是已确认但不阻断当前后端安全发布的产品/运营缺口：Dashboard overview 与 learner progress 仍是契约占位；章节/小节/作业缺少 PATCH、DELETE 和重排；发布前校验缺少可定位的操作入口；课程列表缺少搜索、筛选、复制和批量操作；认证页英文及管理页暴露技术 ID/错误码属于 UX backlog。

## 已完成的前端切片

- Dashboard 外壳：统一局部 Skeleton、空数据、401/403/404/409/失败状态；入口、菜单和页面边界按具体权限码 fail-closed，未知子路由不再渲染旧页面；已注册的契约阻塞路由保留各自工作流和高风险操作壳。
- 读写权限反馈：课程列表与详情、站点内容、案例、团队、品牌、社交账号、留言、资格、订单、媒体、批改和 RBAC 页面按具体写权限隐藏写入口，并在读取成功但写权限缺失时显示共享“只有读取权限”提示；不把 403 或无写权限转为空列表。
- 失败状态文案：网络请求错误统一使用中文重试提示，后端已知业务 message 原样保留。
- DataTable 基础：服务端分页越界回退、保留旧数据的刷新提示、刷新/分页重复操作禁用、已知列偏好容错、动态列读取签名保护和表格内紧凑错误态；移动端分页触控目标扩大、真实列表提供页面级表格名称，而桌面密度保持不变。
- Sidebar 移动交互：内部链接跳转后自动关闭抽屉，当前路由高亮、展开状态持久化和 `aria` 关系保持不变。
- 用户与课程只读体验：用户身份字段、课程列表和课程详情的冻结字段已接入 Query、分页、刷新、列偏好和响应式表格；用户列表已接入 `search/isActive/emailVerified/roleId` 白名单筛选，用户状态和角色管理已接入，`tags` 不属于当前详情契约。
- 课程教师绑定：课程详情通过 `GET /api/admin/roles` 定位内置 `teacher` 角色，再用 `GET /api/admin/users?roleId=...&search=...` 展示可搜索候选用户并保留分页总数；复选框整体替换仍提交冻结的 `teacherUserIds`，已禁用教师不能新增选择，搜索过滤后仍保留已加载的启用状态，状态未知时禁止保存。
- Dashboard 类型适配：用户、角色、权限、作业、提交和批改响应集中归一化 camelCase 与文档字段别名；请求体继续使用冻结的 camelCase 字段。
- 选择器分页：受限课程、作业、教师候选、角色和权限注册表等需要完整选项集合的 Query 按冻结分页响应的 `total` 读取全部页面；普通表格继续保留服务端分页。
- 站点内容版本工作流：`site-config/home-content` 已接入文档读取、固定 Schema 草稿编辑、预览、版本历史、发布和带当前密码的回滚；前端校验与后端固定字段、链接安全、数组 ID 唯一规则保持一致。
- RBAC：角色 CRUD、权限注册表读取、角色已有权限读取和角色权限写入使用冻结路径；删除角色、权限变更和用户角色替换保留当前密码、高风险对象与冲突重载；只有权限注册表 ID 与角色返回的 `permissionIds` 完整对应时才渲染勾选结果，`admin/teacher` 内置角色只读。
- 审计日志：`GET /api/admin/audit-logs` 已接入分页、`action`、`resourceType`、`resourceId`、`actorId`、`from`、`to` 白名单筛选；`GET /api/admin/exports/audit-logs.csv` 已接入当前筛选导出、固定字段确认和非 envelope 下载错误态；时间范围提交前校验，导出失败显示操作错误并保留当前筛选。
- 系统告警：`GET /api/admin/alerts` 已接入 `status`、`severity`、`type`、`from`、`to` 白名单筛选，包含 `inquiry_notification_failure`；`POST /api/admin/alerts/:alertId/resolve` 已接入确认弹窗、重复提交禁用、成功刷新和 409 冲突重载；时间范围提交前校验，解决失败显示操作错误并保留告警对象。
- 课程访问资格：已接入受限课程选择、`GET /api/admin/courses/:courseId/access-grants` 分页流水、人工赠送和 `POST /api/admin/access-grants/:grantId/revoke`；撤销弹窗展示目标与后果并要求当次当前密码，写入失败保留表单，`409 ACCESS_GRANT_STATE_CONFLICT` 支持重新加载。
- 线下课程订单：已接入 `GET/POST /api/admin/course-orders` 和确认收款、取消、整单退款；创建固定产生 `pending`，确认与退款要求当次当前密码，页面展示订单资格关联并在 409 时支持重载。
- 商务留言：已接入 `GET /api/admin/inquiries` 列表和详情、`search/service/isRead/deleted/from/to` 白名单筛选、`PATCH` 已读切换、`DELETE` 软删除和 `POST /restore` 恢复；删除前展示目标与保留后果，写入失败支持重试和 409 重载。
- 品牌与社交账号：已接入 `GET/POST /api/admin/brands`、`GET/PATCH/DELETE /api/admin/brands/:brandId`、`GET/POST /api/admin/social-accounts` 和 `GET/PATCH/DELETE /api/admin/social-accounts/:accountId`；列表保留服务端分页与 `isActive` 筛选，写入使用冻结字段，激活/停用、软删除、409 重载和名称确认均已接入。
- 媒体资产：已接入 `GET/POST /api/admin/media-assets`、详情 `PATCH/DELETE` 和临时播放授权；上传使用固定 `file/kind/title` multipart 字段、`Idempotency-Key` 和原 key 重试，资产列表支持 `kind/status` 服务端筛选，写权限按 `media.write` 控制。
- 媒体任务：已接入 `GET /api/admin/media-jobs/:jobId` 和失败任务人工重试；页面明确不猜测不存在的全量任务列表，展示租约、尝试次数和脱敏错误。
- 存储容量：已接入 `GET /api/admin/storage/capacity`；按 `media.read` 控制读取，展示四类容量、预算、预警/阻断阈值、视频上传阻断和过期快照状态。
- 课程与官网媒体引用：课程封面、课程小节视频、案例封面/视频、团队头像、品牌/社交账号 Logo、站点 Logo 和首页 Hero 图片均使用共享受控媒体资产选择器，按 `kind=image|video&status=ready` 读取分页结果；上传仍由媒体资产页面负责，前端不复制上传请求层。
- 提交附件：批改页读取提交响应中的 `attachments`，按 `POST /api/admin/submission-attachments/:attachmentId/download-token` 获取短期下载地址；下载失败保留当前提交详情并允许复用同一变量重试。

## 当前阻塞

| 页面/能力                      | 前端适配点                                                                                                                 | 缺少的后端事实                                                                                                                         | 当前 UI 行为                                                                                                                                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard 入口权限             | `/api/me/permissions`                                                                                                      | 真实 Cookie Session 联调仍需验证；课程对象范围不由 bootstrap 返回                                                                      | 已接入 `managementRoles` 与 `permissionCodes`；全局入口和后台壳按 `admin.access` fail-closed，具体 `/api/admin/*` 仍由后端实时鉴权                                                                                             |
| 其他导航权限码映射             | `src/routes/admin/route.tsx` 子导航权限过滤                                                                                | 服务配置页面的正式读取/写入权限码仍未冻结；存储使用已冻结的 `media.read`，案例、团队、品牌和社交账号统一使用 `site-content.read/write` | 存储容量已进入媒体与运维主导航并按 `media.read` 过滤；服务配置继续隐藏，已注册直接 URL 进入页面自身的契约工作流壳，不伪装成 403 或猜码替换                                                                                     |
| 用户与角色字段                 | `/api/admin/users*`、`/api/admin/users/:userId/roles`、`/api/admin/roles*`                                                 | `tags` 明确不属于详情契约；真实 Cookie Session 联调仍需验证                                                                            | 用户列表和详情已接入 `emailVerified/isActive/roles` 及 `search/isActive/emailVerified/roleId` 白名单筛选；状态修改和角色替换要求当次当前密码，失败保留表单，409 支持重载；不渲染 tags                                          |
| 管理员邮箱重置                 | `/api/admin/users/:userId/email-reset`                                                                                     | API.md 同时列出并否定该 endpoint，后端 route 当前不存在，需后端会话统一契约语义                                                        | 不渲染邮箱重置入口；继续使用用户本人邮箱变更和 better-auth 密码重置流程，不提供管理员绕过验证的临时按钮                                                                                                                        |
| 角色既有权限读取               | `GET /api/admin/roles/:roleId/permissions`                                                                                 | Dashboard 工作树的 `docs/backend/API.md` 尚未同步后端最新已冻结章节；前端不修改后端契约语义                                            | 当前前端已接入读取；保留字段对应性校验，不渲染未知 ID，内置角色权限只读                                                                                                                                                        |
| 概览                           | `/api/admin/dashboard/overview`                                                                                            | 待批改、留言、媒体任务、告警、课程、学员、订单、三 Bucket 容量摘要字段                                                                 | 显示局部指标卡和契约字段，不填充旧用户/角色统计                                                                                                                                                                                |
| `site-config` / `home-content` | `/api/admin/site-content/:key` 全套操作                                                                                    | 无；后端固定 Schema 已冻结并实现，真实 Cookie Session 联调仍需验证                                                                     | 固定字段草稿编辑、预览、版本历史、发布和回滚已接入；前端拒绝未知字段、危险链接和重复数组 ID，409 重载后同步最新草稿，写失败保留表单内容                                                                                        |
| 案例/团队                      | `/api/admin/portfolio`、`/api/admin/team`                                                                                  | 无；字段、通用分页、`isActive` 筛选、`site-content.read/write` 权限和软删除语义已冻结并实现                                            | 已接入列表、服务端显隐筛选、创建、编辑、状态切换和软删除；团队关联案例按分页读取全部未删除案例，删除引用冲突展示后端 message 并支持重载                                                                                        |
| 课程运营                       | `/api/admin/courses*`、chapters、lessons、assignments、teachers                                                            | 媒体资产 `ready` 状态仍由发布接口校验；真实 Cookie Session 和对象级范围仍需联调确认                                                    | 课程列表、详情、编辑、软删除、章节、小节、作业、教师候选/多选绑定和发布已接入；发布结果原样展示结构、媒体和教师校验错误                                                                                                        |
| 章节/小节/作业二次维护         | `POST /api/admin/courses/:courseId/chapters`、`POST /api/admin/chapters/:chapterId/lessons`、`POST /api/admin/assignments` | 章节、小节、作业的 PATCH、DELETE、排序/重排接口和对应冲突字段尚未冻结                                                                  | 前端已完成读取和新增；详情页明确说明不能编辑、删除或重排，不猜测新 endpoint                                                                                                                                                    |
| 提交/进度                      | `/api/admin/assignments/:assignmentId/submissions`、reviews、submission-attachments                                        | 提交状态筛选及独立进度列表 endpoint 尚未完整定义                                                                                       | 作业级提交列表、已授权课程结构驱动的课程筛选、提交附件下载、提交版本详情和批改历史已接入；作业名称来自作业实体，课程归属只从已授权课程结构解析；教师缺少 `courses.read` 时 fail-closed；提交状态筛选和学习进度列表保持契约阻塞 |
| 媒体/容量/运维                 | media-assets、media-jobs、storage/capacity、alerts、audit-logs、exports                                                    | 媒体资产、媒体任务和容量 API 已冻结；媒体任务没有全量列表/历史 endpoint，真实 R2/Worker 环境仍需 smoke 和 Cookie Session 联调          | 媒体资产、媒体任务详情/重试、容量、审计查询、当前筛选 CSV 和告警读取/解决已完成；媒体任务页面明确按 `jobId` 查询，不伪造全量任务表                                                                                             |
| 服务配置                       | 后端 API 文档未列出 Dashboard 配置 endpoint                                                                                | 固定配置 Schema、脱敏规则、写审计字段                                                                                                  | 当前仅显示契约工作流和风险边界占位页；不调用旧 `/api/admin/config`，不从前端导入 `src/modules/*`                                                                                                                               |

## 联调规则

- 不添加永久 mock、fixture 或第二套请求层。
- API 可用后删除对应契约阻塞分支，接入真实字段和 TanStack Query invalidate。
- 后端返回 `401/403/409` 时，前端分别显示重新登录、无权访问和冲突重载；403 不转为空状态。媒体资产和媒体任务的 409 重载会清理当前 mutation 错误并重新读取资源。
- 未冻结 endpoint 的稳定错误码不在前端猜测；页面只展示已知 HTTP 状态，并标记稳定错误码待契约冻结。
- 高风险写操作在 API 明确密码字段和错误码前，不实现“看起来可用”的确认/退款/回滚按钮。

## 当前验收证据

- Dashboard 相关目标测试：固定 Schema、媒体资产/任务、容量、课程媒体选择器、提交附件下载、读写权限状态和前序 Dashboard 契约测试已通过；完整计数以本轮全量命令输出为准。类型检查、生产构建、相关文件 Prettier 和 `git diff --check` 需在本轮收尾命令后更新。
- 浏览器未登录检查：使用本地 Vite `http://localhost:3001`，`1385x840` 和 `390x844` 访问 `/admin/courses` 均保留 callback URL；已检查页面 `scrollWidth` 与 viewport 一致，控件溢出数为 0。此前 `/admin/users`、`/admin`、`/admin/site-config` 的相同未登录检查仍保留。
- 仍未完成：管理员/teacher 成功会话下的真实菜单、成功列表、403、409 和课程对象范围联调；当前需要在后端身份切片合入 Dashboard 联调环境后，用真实 Cookie Session 验证 `/api/me/permissions` 与用户详情、状态、角色接口。
