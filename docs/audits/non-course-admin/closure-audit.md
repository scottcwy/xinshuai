# 非课程 Admin 闭环审计

## 范围与结论

审计基于 `BASE_SHA=3c7c27d74df2af379dcc7d43bb8a87a18bf47128`，工作树为本候选 worktree，范围是 Admin shell 当前注册的非课程页面及其实际调用链：UI、API route、service、permission、audit 和 error mapping。

本次确认并修复两处生产断链：

1. RBAC 的角色创建、修改、删除和用户角色替换更新数据库后没有写业务审计，也没有把当前操作人和请求审计上下文传入 service。
2. 媒体管理的 `MEDIA_STATE_CONFLICT` 会经过通用 `respErr` 的未知码默认映射，返回 HTTP 400，而状态竞争应返回 HTTP 409。

`site-content` preview 保留。它虽然复用 `getSiteContent`，但存在真实 Dashboard 调用方，且 UI 读取其 `data.draft`，不能按“无调用方重复草稿”退役。

未修改课程路由、课程模块、提交模块、课程资格/订单模块、共享审计基础设施、数据库 schema、迁移、依赖或生成物。

## 闭环矩阵

状态含义：`CLOSED` 表示当前页面的实际调用链有明确契约；`BLOCKED` 表示后端契约不存在，按要求不猜测接口；`REVIEW` 表示存在契约表述需要产品/后端确认，但没有足够证据实施变更。

| Dashboard UI 实际调用方                                                                     | API route -> service                                                                                                  | Permission                                                                 | Audit                                                                    | Error mapping                                                                        | 结论      |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | --------- |
| `/admin/site-config`、`/admin/home-content`，共用 `src/routes/admin/-site-content-page.tsx` | `site-content/:key` 的 document、preview、draft、publish、versions、rollback -> `src/modules/site-content/service.ts` | `site-content.read/write/publish`                                          | draft update、publish、rollback 在事务中写审计                           | `siteContentErrorResponse`，版本竞争为 `VERSION_CONFLICT`                            | `CLOSED`  |
| `/admin/cases`                                                                              | `/api/admin/portfolio`、`/portfolio/:caseId` -> `src/modules/portfolio/service.ts`                                    | `site-content.read/write`                                                  | create/update/delete                                                     | `publicContentErrorResponse`                                                         | `CLOSED`  |
| `/admin/team`                                                                               | `/api/admin/team`、`/team/:memberId` -> `src/modules/team/service.ts`                                                 | `site-content.read/write`                                                  | create/update/delete                                                     | `publicContentErrorResponse`                                                         | `CLOSED`  |
| `/admin/brand`                                                                              | `/api/admin/brands`、`/brands/:brandId` -> `src/modules/brands/service.ts`                                            | `site-content.read/write`                                                  | create/update/delete                                                     | `publicContentErrorResponse`                                                         | `CLOSED`  |
| `/admin/social-links`                                                                       | `/api/admin/social-accounts`、`/social-accounts/:accountId` -> `src/modules/social-accounts/service.ts`               | `site-content.read/write`                                                  | create/update/delete                                                     | `publicContentErrorResponse`                                                         | `CLOSED`  |
| `/admin/inquiries`                                                                          | `/api/admin/inquiries`、`/inquiries/:inquiryId`、`restore` -> `src/modules/inquiries/service.ts`                      | `inquiries.read/write`                                                     | read state、soft delete、restore                                         | `publicContentErrorResponse`，状态竞争为 `409`                                       | `CLOSED`  |
| `/admin/users`、`/admin/users/:userId`                                                      | users list/detail/status/roles routes -> `src/modules/users/service.ts` + `src/modules/rbac/service.ts`               | `users.read/write`、`users.roles.write`                                    | `user.status_changed`；本次新增 `user.roles_changed`                     | route `respErr` 保留稳定码；最后管理员和自禁用冲突为 `409`                           | `CLOSED`  |
| `/admin/media`、`src/routes/admin/-media-asset-picker.tsx`                                  | `/api/admin/media-assets`、detail、playback-token -> upload/management/media service                                  | 读取 `media.read`；写入 `media.write`，编辑器图片允许 `site-content.write` | title update、asset delete；任务 retry 另写审计                          | upload boundary 与 management route 各自映射；本次新增 `MEDIA_STATE_CONFLICT -> 409` | `CLOSED`  |
| `/admin/media-tasks`                                                                        | `/api/admin/media-jobs/:jobId`、`retry`，并读取关联 asset -> `src/modules/media/management-service.ts`                | `media.read/write`                                                         | `media.job_retried`                                                      | `mediaManagementErrorResponse`，状态竞争为 `409`                                     | `CLOSED`  |
| `/admin/storage`                                                                            | `/api/admin/storage/capacity` -> `src/modules/media/capacity-service.ts`                                              | `media.read`                                                               | GET 不写业务审计                                                         | route `respErr`，无快照为稳定 503                                                    | `CLOSED`  |
| `/admin/alerts`                                                                             | `/api/admin/alerts`、`resolve` -> `src/modules/alerts/service.ts`                                                     | route 使用 `requireAdminPermission` + `alerts.read/write`                  | `alert.resolve`；已解决重复请求不重复写                                  | `alertErrorResponse`，非法状态为 `409 ALERT_STATE_CONFLICT`                          | `REVIEW`  |
| `/admin/audit-log`                                                                          | `/api/admin/audit-logs`、`/exports/audit-logs.csv` -> `src/modules/audit/service.ts`                                  | `audit.read`、`exports.read`，route 额外限制 admin                         | 查询无副作用；CSV 导出写 `audit.export`                                  | `auditErrorResponse`；CSV 使用固定响应头                                             | `CLOSED`  |
| `/admin/roles`                                                                              | roles list/create/update/delete、role permissions -> `src/modules/rbac/service.ts`                                    | `roles.read/write/delete`、`roles.permissions.write`                       | 本次新增 `role.created/updated/deleted`；既有 `role.permissions_changed` | route `respErr` 与共享稳定 RBAC 码                                                   | `CLOSED`  |
| `/admin/permissions`                                                                        | `/api/admin/permissions` -> `getPermissions`                                                                          | `roles.read`                                                               | 只读，不写审计                                                           | route `respErr`                                                                      | `CLOSED`  |
| `/admin/` 概览                                                                              | UI 请求 `/api/admin/dashboard/overview`；仓库中没有对应 API route/service                                             | shell `admin.access`                                                       | 无可写入的业务 service                                                   | Dashboard 错误状态可重试，但 endpoint 本身不存在                                     | `BLOCKED` |
| `/admin/settings`                                                                           | `AdminContractRoutePage`；没有 API 调用                                                                               | 未定义                                                                     | 未定义                                                                   | contract placeholder                                                                 | `BLOCKED` |

所有已接入 API 的 `requirePermission` 还会先要求 active `admin` 或 `teacher` 管理角色；使用 `requireAdminPermission` 的审计和告警接口再要求 `admin`。本矩阵中的写入 route 均执行同源校验，RBAC 高风险写入继续执行当前密码校验。

## Preview 调用方核对

已检索 route、Dashboard、文档和测试中的全部 `/preview` 引用：

- 运行时调用方是 `src/routes/admin/-site-content-page.tsx` 的 `previewQuery`，通过 `endpoint(contentKey, '/preview')` 请求 `site-config` 和 `home-content`，渲染 `previewQuery.data.draft`。
- `src/routes/admin/site-config.tsx` 和 `home-content.tsx` 都挂载这个共享页面，因此不是孤立 route。
- API route `src/routes/api/admin/site-content/$key/preview.ts` 执行 `site-content.read`，调用 `getSiteContentPreview`。
- `src/modules/site-content/service.ts` 中 `getSiteContentPreview` 当前复用 `getSiteContent`，返回完整 document shape；这说明实现存在重复查询语义，但不能据此删除有真实调用方的 endpoint。
- `docs/backend/API.md`、`docs/backend/INTEGRATION.md`、`tests/admin-site-content-contract.test.ts` 和 smoke 文档也把 preview 列为固定契约。

结论：route/service/test 均保留；若未来要合并 document 与 preview，应先变更 Dashboard 和固定 API 契约，再单独评估。

## 修复项

### RBAC 业务审计

`src/modules/rbac/service.ts` 现在在数据库事务中写入：

- `role.created`：记录安全的角色 after 快照。
- `role.updated`：记录角色 before/after 快照；同值更新直接返回，不重复写审计。
- `role.deleted`：记录删除前后角色状态，并和 Session 撤销保持同一事务。
- `user.roles_changed`：记录目标用户的 before/after `roleIds` 集合，并和角色映射、Session 撤销保持同一事务。

三个 RBAC route 从 `requirePermission` 返回的当前用户取得 `actorId`，并传递 `requestAuditContext(request)`。审计 payload 不含密码、Session、Cookie 或完整请求体。

### 媒体状态冲突

新增非课程模块 helper `src/modules/media/http.ts`，只在媒体管理 route 局部把 `MEDIA_STATE_CONFLICT` 映射为 HTTP 409，保留稳定错误码和脱敏消息；没有修改共享 `src/lib/resp.ts`。媒体 asset list/detail、job detail/retry route 统一使用该 helper。

## 未闭环与未实施项

- `/api/admin/dashboard/overview` 没有 route/service，概览页仍是明确 contract blocker；没有猜测字段、接口或永久 mock。
- `/admin/settings` 仍是契约 placeholder，设置 API、固定 Schema 和审计规则未定义；未接入旧的 config route。
- `alerts` 文档只明确 `alerts.read/write`，当前 route 还要求 admin 角色。现有默认权限没有证明 teacher 应可读系统告警，因此不擅自放宽门禁，待契约所有者确认。
- `assignRoleToUser` 和 `removeRoleFromUser` 在当前 source tree 中只有定义、没有 Dashboard/API 调用方；本次只修复实际 `roles` 页面和用户角色 PUT 的闭环，未为不可达 service helper 猜测 actor 来源。
- `categories`、`credits`、`invite-codes`、`posts`、`payments`、`subscriptions`、`tickets` 等旧 Admin 页面未注册到当前 Admin shell；没有接入它们的旧 API，也没有删除旧 route。
- 课程、学习端、课程访问/订单、提交/批改以及任何共享审计行为均未在本 worktree 实施。若后续审计发现跨边界问题，应由对应 Agent 处理。

## 验证结果

### 基线

在实现前按要求执行，结果全部为退出码 0：

| 命令                                              | 结果       |
| ------------------------------------------------- | ---------- |
| `rtk pnpm install --frozen-lockfile`              | 0          |
| `rtk pnpm exec vite build`                        | 0          |
| `rtk pnpm typecheck`                              | 0          |
| `rtk pnpm exec tsx --test 'tests/admin*.test.ts'` | 218/218，0 |
| `rtk git diff --check`                            | 0          |

基线 Node 为 `v24.6.0`；项目 `package.json` engines 为 `>=22.12.0 <23`，因此存在既有 Node 版本警告。Vite 还有既有大 chunk warning，不是本次修复引入的失败。

### 最终

报告落盘后的最终收尾验证结果：

| 命令                                              | 结果                                           |
| ------------------------------------------------- | ---------------------------------------------- |
| `rtk git diff --check`                            | 0                                              |
| `rtk pnpm typecheck`                              | 0，No errors found                             |
| 相关定向测试（闭环、RBAC、媒体及后端回归）        | 95/95，0                                       |
| `rtk pnpm exec tsx --test 'tests/admin*.test.ts'` | 221/221，0；新增本审计测试 3 项                |
| `rtk pnpm exec vite build`                        | 0；client + SSR 完成，只有既有大 chunk warning |

以上结果是在报告落盘后重新执行的最终结果。
