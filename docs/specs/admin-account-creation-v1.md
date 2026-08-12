# 管理后台创建账号（账号=邮箱）V1

> 状态：`FROZEN / IMPLEMENTED`（本文件是本次账号功能的唯一实施规格；边界冻结，代码已实现）。

## 目标

让管理员在管理后台直接新增一个账号（邮箱 + 密码），创建成功后可将邮箱、密码和登录地址分享给他人。账号复用现有 `user` 身份，不引入第二套账号体系，不改变登录方式与 RBAC。

## 范围

1. `POST /api/admin/users`：管理员创建普通学员账号（姓名、邮箱、密码）。
2. 管理后台用户列表页新增“新建账号”入口：表单含姓名、邮箱、密码、确认密码、操作人当前密码；成功后展示一次凭据（邮箱、密码、登录地址）供复制，并刷新用户列表。
3. 创建过程在一个事务内完成：写入 `user` + `account`（`provider_id='credential', account_id=user_id`，密码用 `better-auth/crypto` 的 `hashPassword`），并写 `user.created` 审计。
4. 复用权限码 `users.write`（同步更新其描述文案为“创建用户、修改用户状态”）。

## 冻结边界（本期禁止实现）

- 不引入用户名登录、`username()` 插件、`accountType` 或任何非邮箱身份。
- 不启用 Better Auth `admin()` 插件，不新增第二套 role/权限体系。
- 不给账号伪造 `xxx@example.com` 假邮箱。
- 不新增数据库表、不新增迁移；`user` / `account` / `session` 三套 Schema 模板均不改动。
- 创建接口不分配任何角色；角色分配仍走现有 `PUT /api/admin/users/:userId/roles`。
- 不提供管理员修改/重置已存在用户密码的接口（超出本期范围，密码遗忘仍走 better-auth password reset）。
- 接口响应不返回密码；密码不写入数据库（除 account.password 哈希）、不写入审计、不写入日志。

## 决策（已冻结）

- **邮箱验证例外（管理员背书）**：管理员创建的账号 `emailVerified` 直接置 `true`，账号创建后立即可登录。权威文档（SECURITY.md / DATA_MODEL.md / API.md）中“`emailVerified` 始终保持真实状态、不得伪造”的约束针对用户自助验证链路；管理员通过 `POST /api/admin/users` 背书的账号，`emailVerified=true` 属于管理员身份授予，不作为伪造，且该次授予必须落入 `user.created` 审计（`after` 记录 `emailVerified: true` 与 `emailHash`）。
- 创建账号是高危写操作：要求同源 Origin（`requireSafeMutationOrigin`）+ 操作人当次 `currentPassword`（`verifyCurrentPassword`），与现有 `users.write` 家族一致。
- 新账号默认 `isActive=true`、无角色（普通学员）、`name` 为管理员填写值，`email` 服务端统一 `trim + toLowerCase` 后入库；重复邮箱返回 `409 EMAIL_EXISTS`（数据库唯一约束兜底）。
- 密码最小 8 位（与注册页 `signUpSchema` 一致），服务端强制校验。
- **限流（对齐现有管理端维度）**：按操作人维度 `admin:user-create:{actorId}`，10 次/小时，复用 `enforceDbRateLimit`（fail-open 语义沿用现有实现）。限流检查必须放在 `verifyCurrentPassword` 之前，成功与失败均计数、不重置，防止持有会话但不知道密码的攻击者无限试当前密码；不使用 IP 维度（现有管理端限流全部为 actor-only，且“可信代理链和真实客户端 IP 解析尚未冻结”）。

## 数据 / 接口

权威文档：`docs/backend/API.md`（管理用户章节）、`docs/backend/DATA_MODEL.md`（身份与 RBAC）、`docs/backend/SECURITY.md`（高风险操作与审计）。

### 接口

`POST /api/admin/users`（同路径已有 `GET`，文件路由追加 `POST` handler）

- 门禁顺序：`requirePermission(request, 'users.write')` → `requireSafeMutationOrigin(request, envConfigs.app_url)` → `enforceDbRateLimit('admin:user-create:{actorId}', 10/h)` → `verifyCurrentPassword(request, currentPassword)`。
- 请求体：`{ name: string, email: string, password: string, currentPassword: string }`，均必填。
- 校验：
  - `name`：复用 `profile-service.ts` 的名称规则（trim 后 1–100 字符，拒绝纯空白/控制字符/HTML 标签）。
  - `email`：合法邮箱且 trim 后 ≤254 字符。
  - `password`：≥8 字符。
- 成功：`200` 返回与列表项一致的 `AdminUser` 字段 `{ id, name, email, emailVerified, isActive, image, createdAt, updatedAt, roles: [] }`，**不含密码**。
- 失败：
  - `401 UNAUTHORIZED`（未登录/邮箱验证策略开启时未验证）
  - `403 FORBIDDEN`（无 `users.write` 权限）、`403 CSRF_ORIGIN_MISMATCH`
  - `403 INVALID_PASSWORD`（操作人当前密码错误；与现有 `users.write` 家族一致，`resp.ts` 已映射 403）
  - `400 PASSWORD_REQUIRED`（当前密码为空，`resp.ts` 已映射 400）
  - `400 VALIDATION_ERROR`（请求体非法/密码过短/名称非法）
  - `409 EMAIL_EXISTS`（邮箱已存在；需在 `src/lib/resp.ts` 注册 `EMAIL_EXISTS: 409` 与稳定中文消息，否则会落到默认 400）
  - `429 RATE_LIMITED`（限流）

### 服务层（`src/modules/users/service.ts` 新增 `createUser`）

签名：`createUser({ actorId, request, name, email, password })`。单事务：

1. 规范化邮箱（trim + lowercase）。
2. 预查 `user.email` 唯一，命中抛 `EMAIL_EXISTS`。
3. `insert user`：`id=getUuid()`、`name`、`email`、`emailVerified=true`、`isActive=true`、`image=null`、`utmSource=''`、`ip=''`、`locale=''`。
4. `insert account`：`id=getUuid()`、`accountId=userId`、`providerId='credential'`、`userId`、`password=await hashPassword(password)`（`import { hashPassword } from 'better-auth/crypto'`）。
5. `writeAuditLogInTransaction(tx, { actorId, action: 'user.created', resourceType: 'user', resourceId: userId, after: { emailHash: sha256Hex(email), name, emailVerified: true }, auditContext: requestAuditContext(request) })`。禁止完整邮箱与密码入审计。
6. 返回 `getAdminUserFromExecutor(tx, userId)`。

并发重复邮箱由数据库唯一约束兜底。唯一冲突错误码按 provider 识别并统一映射为 `EMAIL_EXISTS`：PostgreSQL `23505`、MySQL `1062`、SQLite `SQLITE_CONSTRAINT_UNIQUE`（三套 Schema 的 `user.email` 均唯一）；实现为 provider 感知的小函数。

## 页面

- `/admin/users` 页头新增“新建账号”按钮（仅 `users.write` 权限可见）。
- 弹窗表单：姓名、邮箱、密码、确认密码、当前密码；前端校验与注册页一致（邮箱格式、密码 ≥8、两次一致），`name` 复用后端同一规则；密码与当前密码输入框设置 `autoComplete="new-password"`，阻止浏览器把新账号密码存入操作人自己的密码管理器。
- 提交成功后切换到“凭据展示”面板：显示邮箱、密码、登录地址（`window.location.origin + '/sign-in'`），提供一键复制；密码不持久化到任何前端存储。
- 关闭/离开弹窗时必须清空表单与内存中的密码字段（防组件实例复用导致密码从 React state 复活）；复制采用“复制后尽力清理系统剪贴板，或明确提供手动复制、不自动写入剪贴板”的实现。
- 成功后失效 `['admin-users', ...]` 相关 Query 并刷新列表。

## 文档同步（与代码同一提交）

- `src/lib/resp.ts`：注册 `EMAIL_EXISTS: 409` 与稳定中文消息（如“邮箱已被使用”）。
- `docs/backend/API.md`：管理用户章节新增 `POST /api/admin/users` 契约（含 `EMAIL_EXISTS` 等错误码）；章节首句更新为“用户读取要求 `users.read`，创建与状态修改要求 `users.write`”；身份章节补充管理员背书例外条款。
- `docs/backend/DATA_MODEL.md`：身份与 RBAC 约束补充管理员创建账号语义（事务写入 user+account、管理员背书 `emailVerified` 例外条款、密码哈希来源、无新表）。
- `docs/backend/SECURITY.md`：高风险操作清单加入“创建用户”；审计事件清单加入 `user.created`；限流现状补充“创建账号（10 次/小时/操作人，actor-only）”；`emailVerified` 真实性约束补充管理员背书例外条款。
- `docs/dashboard/README.md`：用户与资格条目补充“新建账号（邮箱+密码）”。
- `docs/backend/ROADMAP.md`：账号创建标记 `IMPLEMENTED`。
- `src/core/auth/permissions.ts`：`users.write` 描述改为“创建用户、修改用户状态”（代码注册表为权威，`rbac:init` 同步）。

## 测试

- `tests/admin-users-contract.test.ts`：新增契约断言——用户页存在“新建账号”入口与表单字段、`POST /api/admin/users` 使用 `users.write` + `requireSafeMutationOrigin` + `enforceDbRateLimit` + `verifyCurrentPassword`（且限流在密码校验之前）、响应不含密码、审计动作为 `user.created` 且 `after` 只含 `emailHash/name/emailVerified` 不含完整邮箱与密码。
- 服务层/接口级验证：重复邮箱返回 `EMAIL_EXISTS`（含各 provider 唯一冲突映射）；密码过短/名称含 HTML 返回 `VALIDATION_ERROR`；空当前密码返回 `PASSWORD_REQUIRED`；当前密码错误返回 `403 INVALID_PASSWORD`；无权限返回 `403`；限流返回 `429`。
- `tests/backend/frozen-api-matrix.test.mjs`：该测试已断言“API.md 标记 IMPLEMENTED/VERIFIED ⇒ 磁盘有对应 route 文件与 handler”，实现后 `POST /api/admin/users` 必须出现在 API.md 且存在 route，测试自动覆盖。

## 验收

- 管理员可在用户列表页创建账号，新账号立即可用现有邮箱登录页登录。
- 创建失败（重复邮箱、密码过短、名称非法、当前密码错误、空当前密码、无权限、限流）返回稳定的错误码，不产生部分写入。
- 审计存在 `user.created` 且不含密码/完整邮箱；接口响应不含密码；弹窗关闭后密码不可从内存状态复活。
- 相关契约测试、`pnpm check`、`pnpm build` 与 `git diff --check` 通过；不提交、不合并（提交动作由用户决定）。
