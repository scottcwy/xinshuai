# Media Runtime Edge Tests — 审查交接文档

## 基本信息

| 项目        | 值                                                                   |
| ----------- | -------------------------------------------------------------------- |
| Worktree    | `~/Documents/星枢AI/shipany-edge-media-runtime`                      |
| 分支        | `codex/edge-media-runtime`                                           |
| 基线 commit | `f3e9604`                                                            |
| 最终 commit | `83b16dd` + working tree fix（未提交）                               |
| 测试命令    | `./node_modules/.bin/tsx --test tests/backend/media-edge-*.test.mjs` |
| 当前结果    | **52 pass / 0 fail**（无 PostgreSQL 环境下）                         |

## 文件清单

```
tests/backend/
├── -media-edge-helpers.mjs              # 共享基础设施
├── media-edge-upload-idempotency.test.mjs  # Phase 1: 幂等/租约/并发
├── media-edge-worker-crash.test.mjs        # Phase 2: Worker 崩溃/接管
├── media-edge-playback-security.test.mjs   # Phase 3: Playback 安全
└── media-edge-real-deps.test.mjs           # Phase 4: 真实依赖 (BLOCKED)
```

## 测试基础设施 (`-media-edge-helpers.mjs`)

### 并发原语

- `createBarrier(N)` — N 方同步屏障，所有 party 到齐后同时释放，无随机 sleep
- `createLatch(N)` — 倒计时门闩
- `runConcurrent(N, fn)` — barrier 同步后并发执行 N 个 async fn，返回 `Promise.allSettled` 结果

### Fake Adapters（可观察调用次数和对象状态）

| Adapter                            | 用途                  | 故障注入                                                 |
| ---------------------------------- | --------------------- | -------------------------------------------------------- |
| `createFakeR2ObjectStore(opts)`    | 内存 Map 模拟 R2      | `failPutAfter`, `failDeleteAfter`, `putDelayMs`, `onPut` |
| `createFakeFfmpegRunner(opts)`     | 写 fake HLS 输出      | `behavior: 'fail' \| 'timeout'`, `failAfterCalls`        |
| `createFakeFfprobeInspector(opts)` | 返回可配置 probe 结果 | `shouldFail`, 自定义 `result`                            |
| `createFakeClamAvScanner(opts)`    | 返回 clean/infected   | 自定义 `result`                                          |
| `createFakeDownload(opts)`         | 写 minimal ftyp 文件  | `shouldFail`, `failAfterCalls`                           |

## Phase 1: 上传幂等与租约（需要真实 PostgreSQL）

**环境门控**: 检测 `DATABASE_PROVIDER=postgres` + `DATABASE_URL`，缺少时输出 BLOCKED 并 skip。

覆盖场景：

1. 同一 actor+endpoint+key+hash 并发 20 次 claim → 恰好 1 个 claimed
2. 同一幂等键不同文件内容 → `IDEMPOTENCY_CONFLICT`
3. 同一幂等键不同 kind → `IDEMPOTENCY_CONFLICT`
4. 同一幂等键不同 endpoint → 独立请求（唯一索引是 actor+endpoint+key）
5. preflight 成功后 final hash 不同 → finalize 拒绝
6. lease 到期前 1ms / 恰好到期 / 到期后 1ms → 精确边界断言
7. succeeded 请求 replay → 响应一致
8. failed 请求 TTL 过期后重新 claim
9. 24h 幂等 TTL 精确边界
10. video 槽位=1 / nonVideo 槽位=4 溢出 → `MEDIA_UPLOAD_BUSY`
11. lease 过期后槽位释放
12. `purgeExpired` 与 `complete` 并发竞争（barrier 同步）
13. 失败响应不泄漏 AccessKey/SecretKey

## Phase 2: Worker 崩溃与接管

### 无 DB 部分（FFprobe/FFmpeg 输入边界）

- 0/0 fps、denominator=0、NaN/Infinity/负 duration
- 无视频流、0 宽高、极大分辨率、负 fps、非 video kind、空 container

### 需要 PostgreSQL 部分

- 领取 job 后 crash → lease 过期 → 第二 Worker 接管
- 5 并发 claim 同一 job → SKIP LOCKED 保证单 winner
- 旧 Worker renew 失败（`MEDIA_LEASE_REQUIRED`）
- attempts 不重复递增（1→2 精确）
- retry exhausted → 恰好 1 个 critical alert
- FFmpeg 失败 → R2 零残留
- 部分 HLS segment 上传后 crash → 补偿删除
- 临时目录清理（无 `worker-*` 残留）
- asset/job 状态组合合法性

## Phase 3: Playback 安全（纯 crypto，无 DB）

- token 过期（负 TTL）、篡改 payload/signature、不同 secret、双重编码、10KB 超长、空 token、多点
- scope 隔离（me≠admin≠public）
- `playbackErrorResponse` 消息脱敏 → 固定公开文案，未知错误统一降级
- manifest `../` 穿越、绝对 URL、URL 编码穿越、相似 bucket 前缀
- 空行跳过、query string 剥离
- object key bucket class 强制、路径穿越、空段、反斜杠、dot 段
- token 不含 sourceKey/manifestKey、TTL=10min、URL 无 query string

## Phase 4: 真实依赖 (全部 BLOCKED)

| 测试               | 解锁条件                                                    |
| ------------------ | ----------------------------------------------------------- |
| ClamAV clean/EICAR | `MEDIA_CLAMAV_HOST` + `MEDIA_CLAMAV_PORT`（运行中守护进程） |
| 外部日志脱敏       | `LOG_QUERY_ENDPOINT` 或 `CADDY_LOG_PATH`                    |
| DB 迁移安全        | `PROD_DB_REPLICA_URL`（脱敏生产副本）                       |
| 备份恢复 RTO       | `R2_BACKUP_*` 凭证 + 临时 PostgreSQL                        |

## 已发现的产品 Bug（已修复）

1. **`playbackErrorResponse` 消息透传**（已修复）
   - 修复位置: `src/modules/media/playback-http.ts`
   - 行为: 公开错误码使用固定文案；未知错误统一返回 `INTERNAL_ERROR / 服务器内部错误`
   - 防护: 上游错误中的 R2 secret、token、内部路径不再进入客户端响应
   - 回归测试: `media-edge-playback-security.test.mjs` 直接导入生产映射器，断言固定文案和未知错误降级

## 运行指南

```bash
cd ~/Documents/星枢AI/shipany-edge-media-runtime

# 无 DB 测试（Phase 2 边界 + Phase 3 全部 + Phase 4 BLOCKED）
./node_modules/.bin/tsx --test tests/backend/media-edge-playback-security.test.mjs
./node_modules/.bin/tsx --test tests/backend/media-edge-worker-crash.test.mjs
./node_modules/.bin/tsx --test tests/backend/media-edge-real-deps.test.mjs

# 需要 PostgreSQL（Phase 1 全部 + Phase 2 DB 部分）
DATABASE_PROVIDER=postgres DATABASE_URL=postgres://user:pass@localhost:5432/staraigc_test \
  ./node_modules/.bin/tsx --test tests/backend/media-edge-upload-idempotency.test.mjs

# 全部
./node_modules/.bin/tsx --test tests/backend/media-edge-*.test.mjs
```

## 约束遵守情况

- [x] 所有修改仅在 `../shipany-edge-media-runtime`
- [x] 未使用 git stash / reset --hard / checkout --
- [x] 未修改其他 worktree
- [x] 未运行全仓库格式化（只格式化本任务文件）
- [x] 并发同步使用 barrier/latch，无随机 sleep
- [x] R2/FFmpeg 故障测试使用 fake adapter（可观察调用次数和对象状态）
- [x] 缺少环境时标记 BLOCKED，未伪造成功
- [x] 未用 mock 结果冒充真实生产证据
- [x] 未通过源码正则断言替代运行时行为（Phase 3 全部是运行时调用）
- [x] 已修复 `playbackErrorResponse` 消息透传并保留回归测试
- [x] Worktree 已保留
