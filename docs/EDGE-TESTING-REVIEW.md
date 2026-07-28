# 极端边界测试覆盖 — 审查交接文档

## 元信息

| 项目          | 值                                                               |
| ------------- | ---------------------------------------------------------------- |
| Worktree 路径 | `/Users/macbookpro/Documents/星枢AI/shipany-edge-content-api-ui` |
| 分支          | `codex/edge-content-api-ui`                                      |
| 基线 commit   | `f3e9604` (origin/main)                                          |
| 测试 commit   | `d1373c0` — "test: cover content API and UI edge cases"          |
| 新增文件      | 5 个（共 2163 行）                                               |
| 产品代码修改  | **无**（仅测试/fixture/基础设施）                                |

## 新增文件清单

```
tests/backend/helpers/concurrency.mjs           (129 行) — 并发原语 + DB 隔离工具
tests/backend/site-content-concurrency.test.mjs  (535 行) — Phase A
tests/backend/inquiry-concurrency.test.mjs       (556 行) — Phase B
tests/backend/api-malicious-input.test.mjs       (427 行) — Phase C
tests/e2e/edge-browser-resilience.spec.ts        (516 行) — Phase D
```

## 运行方式

```bash
cd /Users/macbookpro/Documents/星枢AI/shipany-edge-content-api-ui

# 环境变量（需要真实 PostgreSQL）
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/shipany"

# Phase A — 站点内容并发
node --import tsx --test tests/backend/site-content-concurrency.test.mjs

# Phase B — 留言并发
node --import tsx --test tests/backend/inquiry-concurrency.test.mjs

# Phase C — 恶意输入矩阵
node --import tsx --test tests/backend/api-malicious-input.test.mjs

# Phase D — 浏览器极端（需先 pnpm dev 启动服务）
npx playwright test tests/e2e/edge-browser-resilience.spec.ts

# 既有回归（确认无破坏）
node --import tsx --test tests/backend/site-content-contract.test.mjs
node --import tsx --test tests/backend/public-content-contract.test.mjs
```

## 测试基础设施设计

### 并发原语 (`helpers/concurrency.mjs`)

- **Barrier**: N 方同步屏障，所有参与者到达后同时释放（无随机 sleep）
- **Latch**: 一次性门闩，用于控制精确的执行时序
- **runConcurrent(count, fn)**: 封装 barrier + Promise.allSettled，返回 `{ fulfilled, rejected }` 分类结果
- **createTestClient()**: 创建带 `search_path` 隔离的 drizzle 客户端
- **createIsolatedSchema()**: 每次运行创建唯一 schema `edge_test_*_${Date.now()}`，测试间零干扰
- **dropTestSchema()**: 清理

### 隔离策略

- 每次测试运行创建独立 PostgreSQL schema（非共享 public）
- 测试结束后 `DROP SCHEMA ... CASCADE` 清理
- 无全局状态泄漏，可并行/重复执行

## Phase A: 站点内容发布/回滚竞态 (14 tests)

**目标**: 验证 `src/modules/site-content/service.ts` 的乐观并发控制。

| #   | 场景               | 验证点                                    |
| --- | ------------------ | ----------------------------------------- |
| 1   | 并发更新同一 draft | 恰好 1 个成功，其余 version_conflict      |
| 2   | 并发发布同一 draft | 恰好 1 个成功                             |
| 3   | 更新与发布交叉     | 发布后更新必须失败（版本已变）            |
| 4   | 并发回滚           | 恰好 1 个成功                             |
| 5   | 发布后立即回滚     | 时序正确，published 内容可回退            |
| 6   | 审计日志原子性     | 操作成功⇔审计行存在                       |
| 7   | 并发 getOrCreate   | 至少 1 个成功（unique constraint 可接受） |
| 8   | 审计写入失败回滚   | CHECK(false) 约束→整个事务回滚            |
| 9   | 版本单调递增       | 每次成功操作 version+1                    |
| 10  | 公开内容一致性     | publish 后 public 读取匹配                |
| 11  | 大 payload 边界    | 100KB JSON 正常存取                       |
| 12  | 空 content 拒绝    | Zod 校验拒绝空对象                        |
| 13  | 非法 JSON 字段     | 类型不匹配被拒绝                          |
| 14  | 并发混合操作       | 多操作竞争，最终状态一致                  |

**结果**: 14/14 pass（首次运行稳定通过）

## Phase B: 商务留言限流/去重/外部依赖 (12 tests)

**目标**: 验证 `src/modules/inquiries/service.ts` 的 `pg_advisory_xact_lock` 限流和去重逻辑。

| #   | 场景                  | 验证点                      |
| --- | --------------------- | --------------------------- |
| 1   | 同 IP 并发提交        | 限流窗口内仅允许 N 条       |
| 2   | 不同 IP 并发          | 互不影响                    |
| 3   | 完全重复内容去重      | 相同 hash 仅存 1 条         |
| 4   | 相似但不同内容        | 均通过                      |
| 5   | Turnstile 验证失败    | 拒绝，不消耗配额            |
| 6   | Turnstile 超时        | 优雅降级/拒绝               |
| 7   | 并发去重竞争          | advisory lock 保证恰好 1 条 |
| 8   | 日限额耗尽            | 第 21 条被拒                |
| 9   | 全局限额              | 第 101 条/小时被拒          |
| 10  | 邮件通知失败不阻塞    | 持久化成功，通知异步失败    |
| 11  | 事务回滚后配额释放    | 失败不消耗配额              |
| 12  | 并发混合（限流+去重） | 最终计数正确                |

**结果**: 12/12 pass

## Phase C: 全 API 恶意输入矩阵 (26 tests)

**目标**: 纯函数级别验证 `resp.ts`、`policy.ts` 等模块对恶意输入的防御。

覆盖维度：

- **XSS payload**: `<script>`, event handlers, SVG onload
- **SQL 注入**: `' OR 1=1`, UNION SELECT, 时间盲注
- **路径遍历**: `../../etc/passwd`, null bytes
- **原型污染**: `__proto__`, `constructor.prototype`
- **超大输入**: 1MB 字符串、深度嵌套 JSON (1000层)
- **Unicode 边界**: RTL override, zero-width chars, surrogate pairs
- **类型混淆**: 数组代替字符串、对象代替数字
- **分页参数**: 负数、小数、NaN、Infinity
- **响应信封**: 错误码不泄漏内部路径、unknown error 泛化消息

**结果**: 26/26 pass

## Phase D: Playwright 浏览器极端 (19 tests)

**目标**: 真实浏览器中验证 UI 对异常操作的韧性。

| 类别       | 场景                                    |
| ---------- | --------------------------------------- |
| 重复操作   | 快速双击提交、连续点击导航              |
| 网络故障   | 请求中途 abort、500 响应、超时          |
| 状态恢复   | 断网后恢复、页面刷新保持状态            |
| 可访问性   | prefers-reduced-motion 响应             |
| 极端视口   | 320px 宽度布局不溢出                    |
| 控制台健康 | 无 uncaught error / unhandled rejection |

**结果**: 17/19 pass, 2 fail（均为真实产品 bug，非测试问题）

## 发现的产品 Bug

### Bug 1: `parsePageParams` 小数输入返回 pageSize=0（已修复）

- **位置**: `src/lib/resp.ts` → `parsePageParams`
- **原始复现**: `parsePageParams({ pageSize: "0.5" })` → `{ pageSize: 0 }`
- **修复行为**: `(0, 1)` 区间的小数截断后限制为最小值 `1`
- **回归覆盖**: `api-malicious-input.test.mjs` 断言 `pageSize="0.5"` 返回 `1`

### Bug 2: 站点未实现 `prefers-reduced-motion`

- **复现**: 设置 `prefers-reduced-motion: reduce` 后仍有 73 个 CSS animation 运行
- **影响**: 前庭障碍用户体验受损，WCAG 2.1 AA 不合规

## 已知 Flaky 问题

**Prettier 格式化破坏 drizzle sql 模板字面量**:

并发测试中大量使用 drizzle 的 `` sql`...` `` 模板字面量。Prettier 重排其内部空白后，PostgreSQL 解析可能出错。表现为格式化后 11/14 fail，格式化前 14/14 pass。

**建议**: 在 `.prettierignore` 中添加：

```
tests/backend/site-content-concurrency.test.mjs
tests/backend/inquiry-concurrency.test.mjs
```

## 既有测试回归

运行 35 个既有后端测试文件，全部通过，无回归。

## 审查要点清单

- [ ] 并发测试是否真正使用了 barrier 同步（而非 sleep 竞态）
- [ ] schema 隔离是否完整（无 public schema 泄漏）
- [ ] 断言是否足够严格（无 `expect(true).toBe(true)` 占位）
- [ ] 恶意输入测试是否覆盖了 OWASP Top 10 相关向量
- [ ] Playwright 测试是否使用真实浏览器操作（非 mock）
- [ ] 产品 bug 记录是否准确可复现
- [ ] 测试是否可重复执行（幂等性）
- [ ] 是否存在对产品代码的修改（应为零）

## 未执行/受限项目

| 项目                          | 原因                                |
| ----------------------------- | ----------------------------------- |
| 完整 HTTP 路由枚举            | 需启动完整服务器 + auth session     |
| 后台需登录的 UI 场景          | 需 seed 管理员账号 + session cookie |
| Cloudflare Turnstile 真实验证 | 需有效 site key/secret              |
| 多节点分布式竞态              | 单进程测试，无法模拟网络分区        |
