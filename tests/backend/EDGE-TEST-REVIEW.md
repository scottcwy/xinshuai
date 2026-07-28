# Edge Auth & Business 测试审查交接文档

## 1. 背景与目标

在独立 Git Worktree 中为现有后端补充五组高风险边缘测试，覆盖：

| 阶段 | 文件                              | 覆盖域                                |
| ---- | --------------------------------- | ------------------------------------- |
| A    | `edge-teacher-isolation.test.mjs` | 教师对象级权限隔离                    |
| B    | `edge-rbac-last-admin.test.mjs`   | RBAC、最后管理员、旧 Session          |
| C    | `edge-order-concurrency.test.mjs` | 课程订单与访问资格并发                |
| D    | `edge-submission-race.test.mjs`   | 作业提交次数与附件竞争                |
| E    | `edge-token-lifecycle.test.mjs`   | 授权过期、撤销与已签发 playback token |

**约束**：不修改任何产品代码；发现产品 bug 保留失败测试并标记。

## 2. 环境信息

| 项目          | 值                                                                      |
| ------------- | ----------------------------------------------------------------------- |
| Worktree 路径 | `/Users/macbookpro/Documents/星枢AI/shipany-edge-auth-business`         |
| 分支          | `codex/edge-auth-business`                                              |
| 基线提交      | `f3e9604527410ddc58c187e415c072a2bfd4b0a7`                              |
| 最终提交      | `9e44608528cce52bfe3865953377366ab3e5f1fd`                              |
| 数据库        | PostgreSQL `postgres://xinshu_dev:xinshu_dev@127.0.0.1:5432/xinshu_dev` |
| 应用服务      | `http://localhost:3000`（从主 worktree 运行 `pnpm dev`）                |
| Node          | v22.23.1                                                                |

## 3. 文件清单

```
tests/backend/
├── edge-shared.mjs              # 共享基础设施（request/signIn/Barrier/Latch/DB helpers）
├── edge-fixture-setup.mjs       # 幂等 fixture 脚本（创建用户/角色/课程/章节/作业/授权）
├── edge-teacher-isolation.test.mjs
├── edge-rbac-last-admin.test.mjs
├── edge-order-concurrency.test.mjs
├── edge-submission-race.test.mjs
└── edge-token-lifecycle.test.mjs
```

## 4. 运行方式

```bash
# 前置：确保 postgres 和 dev server (localhost:3000) 运行中
cd /Users/macbookpro/Documents/星枢AI/shipany-edge-auth-business

# 1. 生成 schema.ts（如不存在）
node scripts/db-setup.mjs

# 2. 安装依赖（如 node_modules 不存在）
pnpm install --frozen-lockfile

# 3. 创建/更新 fixture 数据（幂等）
node --import tsx tests/backend/edge-fixture-setup.mjs

# 4. 运行全部边缘测试
node --import tsx --test tests/backend/edge-*.test.mjs

# 5. 运行单个阶段
node --import tsx --test tests/backend/edge-teacher-isolation.test.mjs
```

## 5. Fixture 设计

- **用户**（密码统一 `EdgeTest2026!x5f21f136`）：
  - `edge-admin@fixture.test` — admin 角色
  - `edge-admin2@fixture.test` — admin 角色（用于并发互踢）
  - `edge-teacher-a@fixture.test` — teacher 角色，绑定 courseA
  - `edge-teacher-b@fixture.test` — teacher 角色，绑定 courseB
  - `edge-learner@fixture.test` — 无角色，拥有 courseA 访问资格
- **课程**：`edge-course-a`（含 chapter/lesson/assignment）、`edge-course-b`
- **结构**：通过 DB 直插（绕过 admin API 的 `expectedDraftVersion` 乐观锁要求）
- **幂等性**：所有创建操作先查询是否存在，存在则复用

## 6. 测试结果（最终运行）

| 阶段             | Pass   | Fail  | Skip  | 说明                                                               |
| ---------------- | ------ | ----- | ----- | ------------------------------------------------------------------ |
| A 教师隔离       | 17     | 4     | 0     | 4 fail = fixture 缺少完整 courseVersion                            |
| B RBAC           | 6      | 3     | 3     | 3 fail = 产品 bug + roles API 格式；3 skip = 依赖 roles API        |
| C 订单并发       | 9      | 3     | 0     | 全部 3 fail = 产品 bug                                             |
| D 提交竞争       | 9      | 2     | 0     | 2 fail = fixture 缺少 assignmentVersion                            |
| E Token          | 10     | 1     | 4     | 1 fail = fixture 无 published version；4 skip = 依赖 manifest 端点 |
| **既有测试回归** | **19** | **0** | **0** | 无回归                                                             |

## 7. 已确认产品 Bug（稳定复现）

| #   | 位置                                                               | 现象                                             | 预期                                    |
| --- | ------------------------------------------------------------------ | ------------------------------------------------ | --------------------------------------- |
| 1   | `POST /api/course-assignments/:id/submissions` 并发                | 10 并发中 8 个返回 HTTP 500                      | 应返回 409 + `SUBMISSION_LIMIT_REACHED` |
| 2   | `POST /api/admin/course-orders` 重复 externalTradeNo               | HTTP 500 + `INTERNAL_ERROR`                      | 应返回 409 + 业务错误码                 |
| 3   | `POST /api/admin/course-access-grants` accessDays=MAX_SAFE_INTEGER | HTTP 500（date 溢出）                            | 应返回 400 参数校验错误                 |
| 4   | `PATCH /api/admin/users/:id` 自我禁用                              | HTTP 500 "Only HTML requests are supported here" | 应返回 409 业务拒绝                     |

## 8. 已知 Fixture 限制（非产品 Bug）

| 问题                                               | 原因                                               | 修复方向                                        |
| -------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| 学员端 `/api/courses/:id` 返回 404                 | 课程无完整 `courseVersion`（admin API 要求乐观锁） | fixture 需通过 structure API 正确创建 version   |
| `/api/course-assignments/:id/submissions` 返回 404 | 同上，需要 published version 中的 assignment 映射  | 同上                                            |
| Roles API 创建/删除失败                            | 请求体格式或权限校验细节未对齐                     | 需阅读 `src/modules/admin/roles.ts` 确认 schema |
| Playback manifest 端点 404                         | 需要真实 mediaAsset + HLS manifest 文件            | 需集成 storage 模块或 mock R2                   |

## 9. 审查要点

1. **测试隔离性**：测试是否可能污染开发数据库？（使用 `edge-` 前缀隔离，可安全删除）
2. **并发正确性**：Barrier/Latch 实现是否正确？是否存在虚假通过？
3. **断言充分性**：DB 状态验证是否覆盖了所有关键不变量？
4. **产品 bug 判定**：4 个 bug 是否确认为产品问题而非测试环境问题？
5. **Fixture 限制**：4 个 fixture 限制是否应视为测试覆盖缺口需要补齐？

## 10. 后续建议

- 修复 4 个产品 bug（优先级：#1 并发提交 > #2 重复订单 > #3 边界值 > #4 自我禁用）
- 补齐 fixture 的 courseVersion 创建逻辑，解锁 Phase A/D/E 的 7 个被阻塞测试
- 对齐 roles API 请求格式，解锁 Phase B 的 3 个 skip 测试
- 考虑将 playback token 集成测试对接真实 storage（或 test double）
