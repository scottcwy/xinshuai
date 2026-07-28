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

**修复原则**：先保留失败测试确认根因，再以最小产品改动修复，并保持 fixture 与真实 API 契约一致。

## 2. 环境信息

| 项目          | 值                                                              |
| ------------- | --------------------------------------------------------------- |
| Worktree 路径 | `/Users/macbookpro/Documents/星枢AI/shipany-edge-auth-business` |
| 分支          | `codex/edge-auth-business`                                      |
| 产品基线      | `f3e9604527410ddc58c187e415c072a2bfd4b0a7`                      |
| 修复起点      | `b79d543`                                                       |
| 数据库        | PostgreSQL，由 `.env.development` 提供 `DATABASE_URL`           |
| 应用服务      | 默认 `http://localhost:3000`                                    |
| 测试入口      | `pnpm test:edge`                                                |

## 3. 文件清单

```
tests/backend/
├── edge-fixture-config.mjs       # 固定 fixture 账号和测试环境变量
├── edge-shared.mjs              # 共享基础设施（request/signIn/Barrier/Latch/DB helpers）
├── edge-fixture-setup.mjs       # 幂等 fixture 脚本（创建用户/角色/课程/章节/作业/授权）
├── run-edge-tests.mjs           # 顺序执行 fixture 与测试文件
├── edge-teacher-isolation.test.mjs
├── edge-rbac-last-admin.test.mjs
├── edge-order-concurrency.test.mjs
├── edge-submission-race.test.mjs
└── edge-token-lifecycle.test.mjs
```

## 4. 运行方式

```bash
# 前置：确保 PostgreSQL 运行中
cd /Users/macbookpro/Documents/星枢AI/shipany-edge-auth-business

# 1. 启动当前分支服务
pnpm dev

# 2. 在另一个终端运行全部边缘测试
EDGE_TEST_BASE_URL=http://localhost:3000 pnpm test:edge

# 3. 运行单个阶段（仍会先刷新 fixture）
EDGE_TEST_BASE_URL=http://localhost:3000 pnpm test:edge -- edge-teacher-isolation.test.mjs
```

`VITE_APP_URL` 必须与 `EDGE_TEST_BASE_URL` 同源，否则写请求会被 CSRF 校验拒绝。runner 会加载 `.env.development`、注入固定 fixture 账号，并用 `--test-concurrency=1` 顺序运行测试文件；每个文件内部的并发测试仍由 Barrier 同步执行。

## 5. Fixture 设计

- **用户**（密码统一 `EdgeTest2026!x5f21f136`）：
  - `edge-admin@fixture.test` — admin 角色
  - `edge-admin2@fixture.test` — admin 角色（用于并发互踢）
  - `edge-teacher-a@fixture.test` — teacher 角色，绑定 courseA
  - `edge-teacher-b@fixture.test` — teacher 角色，绑定 courseB
  - `edge-learner@fixture.test` — 无角色，拥有 courseA 访问资格
- **课程**：`Edge Course A (Isolation)` 与 `Edge Course B (Isolation)`，均含 chapter/lesson/assignment 和完整发布快照
- **结构**：固定创建 assignmentVersion、lessonAssignment，并通过课程发布服务生成完整 courseVersion 快照
- **幂等性**：固定实体存在则复用；每次运行清理 edge learner 在 fixture assignment 上的提交
- **隔离性**：测试文件顺序执行，避免 RBAC session 撤销影响订单、教师与 token 阶段

## 6. 测试结果（最终运行）

| 阶段       | Pass   | Fail  | Skip  | 说明                                                     |
| ---------- | ------ | ----- | ----- | -------------------------------------------------------- |
| A 教师隔离 | 21     | 0     | 0     | 固定 Edge Course A/B 与完整发布快照                      |
| B RBAC     | 12     | 0     | 0     | 分页、密码确认、session 撤销和全局管理员不变量均真实执行 |
| C 订单并发 | 12     | 0     | 0     | 重复交易号返回稳定 409，极大天数返回 400                 |
| D 提交竞争 | 10     | 0     | 1     | attachment race 因缺少 pending attachment fixture 跳过   |
| E Token    | 12     | 0     | 3     | 2 个 R2 manifest 场景和 1 个公开作品视频场景跳过         |
| **合计**   | **67** | **0** | **4** | 无产品失败；skip 均有明确外部 fixture 原因               |

## 7. 已修复产品 Bug

| #   | 根因                                                                     | 修复后行为                                                                            |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| 1   | Drizzle 将 PostgreSQL `23505` 包在 `error.cause`，提交服务只检查顶层错误 | 并发 attemptNo 冲突返回 `409 SUBMISSION_STATE_CONFLICT`；`maxAttempts=1` 恰好一个 201 |
| 2   | 订单服务同样漏掉嵌套唯一约束错误                                         | 重复 `externalTradeNo` 恰好一个 201、一个 `409 COURSE_ORDER_EXTERNAL_TRADE_CONFLICT`  |
| 3   | `accessDays/days` 只校验正整数，没有业务上限                             | 统一限制 `1..36500`；超限在课程、订单、手工授权入口返回 400                           |

原文档中的“自我禁用产品 Bug”是错误测试契约：正确端点为 `PATCH /api/admin/users/:id/status`，并要求 `currentPassword`。修正测试后稳定返回 `409 SELF_DEACTIVATION_FORBIDDEN`，无需修改产品实现。

## 8. 剩余 Fixture 限制

| 问题                                | 原因                                             | 后续方向                               |
| ----------------------------------- | ------------------------------------------------ | -------------------------------------- |
| attachment 绑定竞争跳过             | 没有 learner 所有、ready 且仍处于 pending 的附件 | fixture 增加最小 attachment mediaAsset |
| admin/learner manifest 读取跳过     | 本地未配置 private R2 bucket                     | 使用测试 bucket 或 storage test double |
| public portfolio token 生命周期跳过 | 没有绑定 ready 视频的 active portfolio case      | 增加专用 portfolio/video fixture       |

## 9. 审查要点

1. **测试隔离性**：固定 fixture 可重复运行；随机角色均清理；fixture submission 每次清理。
2. **并发正确性**：测试文件顺序执行，文件内部 Barrier 并发；避免跨阶段共享 session 竞争。
3. **断言充分性**：并发提交断言恰好一个 201、其余稳定 409，并复核 DB attemptNo 唯一性。
4. **管理员不变量**：开发库可能存在两个以上管理员，因此断言全局有效管理员数不降到 0，而不是错误假设两个 fixture 用户就是全部管理员。
5. **错误判定**：区分产品错误、错误测试端点、存储配置缺失和 fixture 缺口。

## 10. 后续建议

- 增加 pending attachment fixture，解锁附件唯一绑定竞争测试。
- 为 private R2 使用隔离测试 bucket 或 test double，解锁 admin/learner manifest 内容断言。
- 增加 active portfolio + ready video fixture，完成公开 token 生命周期覆盖。
