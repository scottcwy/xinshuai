# 腾讯云单机部署

## 目标环境

- 腾讯云 CVM：4 核 CPU、8 GB 内存。
- Linux x86_64 或 arm64；部署前确认镜像架构。
- PostgreSQL：同机 Docker 自部署。
- Cloudflare R2：公开资源、私有业务资源、备份三个隔离 Bucket，合计预算 100 GB。
- 公网入口：Caddy，只开放 TCP 80/443 和受限来源 SSH。

## Docker Compose 服务

| 服务           | 责任                            | 建议约束                 |
| -------------- | ------------------------------- | ------------------------ |
| `caddy`        | HTTPS、压缩、反向代理           | 只发布 80/443            |
| `app`          | TanStack Start 应用与 API       | 约 1 GB 内存             |
| `media-worker` | PostgreSQL 轮询、FFmpeg/FFprobe | 并发 1，约 2.5 GB 上限   |
| `postgres`     | 生产数据库                      | 约 2 GB 上限，独立持久卷 |
| `clamav`       | 上传病毒扫描                    | 约 2 GB 上限             |
| `migrate`      | 一次性数据库迁移                | Compose profile，不常驻  |
| `backup`       | 数据库备份上传                  | 独立备份 Bucket 凭证     |
| `capacity`     | R2 ListObjects 容量快照         | 每 30 分钟一次，不常驻   |

宿主机至少保留 1 GB 给操作系统、Docker、Caddy 和页缓存，配置 2-4 GB swap 作为故障缓冲； swap 不替代容量规划。

`media-worker` 使用同一仓库镜像但独立执行 `pnpm worker:media`，不得嵌入 `app` 进程。`app` 和 `media-worker` 共享 `/opt/staraigc/tmp/media/` 临时卷；该卷不得小于 20 GB，视频上传开始前必须保留请求体之外至少 8 GB 可用空间。Worker 转码并发固定为 1，API 视频上传全局并发固定为 1。

## PostgreSQL 初始配置

```text
max_connections = 30
shared_buffers = 512MB
effective_cache_size = 2GB
work_mem = 8MB
maintenance_work_mem = 128MB
wal_compression = on
```

应用连接池总上限建议 `10`。PostgreSQL 只监听 Docker 网络，不映射宿主机 `5432`。

## Migration 回滚边界

- Drizzle migration 在当前仓库按 forward-only 管理；现有基线包含身份、课程、审计和媒体表，不生成会删除整套业务表的 down SQL。
- CI 或上线前演练必须使用临时 PostgreSQL 数据库和独立临时凭证执行 `db:migrate`，核对迁移表、关键业务表、外键和索引，随后删除临时数据库与凭证。
- 临时数据库删除只证明演练环境可清理，不等同于生产数据回滚。生产 schema 不兼容时，停止写入并从上线前 custom-format 备份恢复，再启动上一版本镜像；禁止在生产执行 drop-all 或未经审核的 down SQL。

## 目录与凭证

```text
/opt/staraigc/
  compose.yaml
  .env.production
  Caddyfile
  postgres/
  tmp/media/
  backups/
```

`.env.production` 权限为 `600`，不提交 Git。数据库密码、`AUTH_SECRET`、配置加密密钥和各 R2 凭证独立生成。

- 应用凭证可按最小权限访问公开和私有业务 Bucket，不能访问备份 Bucket。
- Worker 凭证只访问私有业务 Bucket。
- 备份凭证只向备份 Bucket 写入，不能访问业务 Bucket。
- 容量采集使用独立只读凭证分页列举三个 Bucket，不能写入或删除对象；该凭证只注入一次性 `capacity` 服务，不注入 Web 或 Worker。
- 应用运行时凭证不得删除备份。

媒体与留言新增配置必须通过 Compose Secret 或权限 `600` 的环境文件提供，至少包括公开 Bucket 域名、公开/私有 R2 Bucket 与凭证、播放 token 独立签名 Secret、ClamAV 地址、媒体临时目录、Turnstile secret/expected hostname，以及容量采集只读凭证。播放 token Secret 不复用 `AUTH_SECRET`，Turnstile secret 不下发浏览器。

## 容器镜像构建

`.github/workflows/docker-build.yaml` 构建镜像时显式传入
`DATABASE_PROVIDER=postgres`，使构建期生成的 Drizzle Schema 与生产 PostgreSQL
运行时一致。Pull Request 只执行不推送的镜像构建，不登录容器 Registry，也不把
`.env.production` 或其他生产 Secret 写入构建上下文；分支推送和手动触发才允许登录
Registry 并推送镜像。生产环境文件由部署主机或 Compose 运行环境提供，不由 CI 注入。

## 网络与安全组

- TCP 80/443：公网开放。
- SSH：只允许管理员固定 IP，优先密钥登录。
- TCP 3000/5432/3310：不在安全组和宿主机公开。
- Caddy 自动维护 HTTPS 证书；中国大陆 CVM 公开域名需满足备案要求。

## Playback access log 脱敏（外部部署阻塞 / BLOCKING）

仓库内 Web 应用日志已在 `src/server.ts` 进入真实请求链路，只记录 method 和脱敏 pathname。这不能覆盖 Caddy、腾讯云负载均衡/边缘服务、Cloudflare/CDN 或宿主机平台在请求进入应用前生成的 access/error log。这些配置不在仓库中，因此下列验收在生产发布前是外部部署阻塞：

- Caddy/反向代理/CDN 必须在写入日志前识别 playback manifest 路径，将学员路径规范化为 `/api/me/playback/[REDACTED]/manifest.m3u8`；管理预览和公开案例 playback 路径同样替换 token。
- access log 禁止记录原始 request URI（含 query）、playback token 和 Cookie；error log/错误上报禁止携带完整 manifest URL。
- 禁止记录 manifest 响应内容、响应 body 或 R2 签名分片 URL。日志采样、镜像和 WAF 事件也必须遵守同一规则。
- 上线前用一枚专用测试 token 请求 manifest，检查 Caddy、宿主机、云平台和 CDN 的所有可查日志；只允许出现 `[REDACTED]` 路径。任一日志面出现完整 token 都阻断发布。

## 健康检查

- `GET /health/live` 只判断应用进程能否响应，成功返回 HTTP `200` 和 `{ "status": "ok" }`。
- `GET /health/ready` 检查必要的 `AUTH_SECRET` 和数据库 `select 1`；依赖不可用时返回 HTTP `503` 和不泄露原因的 `{ "status": "not_ready" }`。
- 两个端点都禁止缓存，不需要登录，不返回数据库错误、连接串或 Secret。

## 备份与恢复

- `RPO <= 24h`：每日执行 PostgreSQL custom-format 备份并上传独立备份 Bucket。
- `RTO <= 4h`：整机损坏后，能通过固定镜像、Compose、密钥、数据库备份和 R2 对象重建服务。
- 本地保留最近 3 份；R2 保留每日 14 份和每周 8 份，以 20 GB 备份预留为硬约束调整压缩和保留策略。
- 每月至少一次恢复演练到隔离临时数据库，并在重大数据库迁移上线前额外执行；绝不原地覆盖生产库。
- 演练记录固定包含备份对象 Key、SHA-256、开始/完成时间、实际 RTO、Schema 版本、关键表行数和只读 Smoke 结果；验收保持 `RPO <= 24h`、`RTO <= 4h`。
- 备份失败必须返回非零状态、写日志、生成 Dashboard 告警并发送邮件。

仓库提供两个不执行生产恢复的脚本：

- `scripts/backup-postgres.mjs`（`pnpm backup:postgres`）调用 `pg_dump --format=custom`，用 `pg_restore --list` 校验产物，再使用独立 `BACKUP_R2_*` 凭据上传到 `BACKUP_BUCKET/postgres/`；本地默认保留最近 3 份。脚本失败返回非零状态且不打印连接串或 Secret。
- `scripts/restore-check.mjs`（`pnpm backup:restore-check`）要求 `ALLOW_RESTORE_CHECK=true`、`BACKUP_FILE` 和临时 `RESTORE_DATABASE_URL`，先列出归档，再执行 `pg_restore --exit-on-error` 和 `psql select 1`。`NODE_ENV=production` 时硬拒绝执行；演练完成后由运维删除临时数据库和凭据。

备份脚本不读取应用 Bucket 凭据，也不自动连接生产数据库以外的目标；生产定时调度和邮件/告警接线由 Compose 运维环境负责。演练结束后删除临时数据库和凭据，但保留不含 Secret 和业务正文的演练证据。

## CI 质量门禁

仓库的 `.github/workflows/backend-quality.yml` 只负责质量门禁，不自动部署生产；生产发布仍需要授权管理员人工批准。

依赖安全门禁固定要求 `better-auth >=1.6.13`、`drizzle-orm >=0.45.2` 和 `uuid >=13.0.1`；lockfile
对仍在上游兼容范围内的传递依赖固定已修复版本，CI 使用
`pnpm audit --audit-level=high` 阻断 high/critical 漏洞。剩余 low/moderate
报告仍需持续跟踪，不通过降低审计等级或忽略 lockfile 解决。

生产发布前 CI 必须自动通过：

1. 格式、类型检查、单元/集成测试和生产构建。
2. 密钥泄漏、依赖与应用安全扫描。
3. 在上线前数据库副本上执行迁移和回滚演练。
4. 备份恢复演练。
5. `admin/teacher/User` 身份与教师课程对象权限测试。
6. 课程发布、免费/受限访问、资格顺延/撤销、订单确认/退款。
7. 媒体上传/转码/播放授权、作业版本提交/批改、站点内容发布/回滚。

任一关键链路失败必须阻断发布。

## 生产发布与回滚

CI 全部通过不会自动部署生产。授权管理员必须人工批准，然后：

1. 公告维护窗口并停止新写入。
2. 执行上线前完整备份并验证可读。
3. 拉取固定版本镜像，执行 `docker compose config --quiet`。
4. 运行一次性迁移，启动应用并检查 `/health/live` 和 `/health/ready`。
5. 启动 Worker，验证心跳，执行关键 smoke test。
6. smoke test 通过后恢复写入；失败则自动停止继续发布。若 schema 兼容则回滚固定镜像；若 schema 不兼容则按备份恢复预案回滚数据库后再启动上一版本镜像。

旧 `mg.staraigc.cn` 不是回滚目标。

## 运维检查

- `docker compose ps --all`、各服务健康和 Docker 日志轮转。
- PostgreSQL volume、宿主机磁盘、连接数和备份恢复记录。
- 三个 R2 Bucket 分类容量、合计、80%/90% 阈值和备份 20 GB 预留。
- 容量快照 `collectedAt/stale`、30 分钟调度和采集失败告警；失败不得写入零值。
- Worker 心跳、待处理任务数、失败数和 ClamAV 病毒库更新时间。
- Caddy 证书续期、HTTPS 响应和腾讯云告警通知。
