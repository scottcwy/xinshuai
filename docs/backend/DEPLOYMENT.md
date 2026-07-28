# 腾讯云单机部署

## 目标环境

- 腾讯云 CVM：4 核 CPU、8 GB 内存。
- 只支持 Linux x86_64；CVM 必须通过 `uname -m` 验证为 `x86_64`。
- PostgreSQL：同机 Docker 自部署。
- Cloudflare R2：公开资源、私有业务资源、备份三个隔离 Bucket，合计预算 100 GB。
- 公网入口：Caddy，只开放 TCP 80/443 和受限来源 SSH。

## Docker Compose 服务

| 服务            | 责任                            | 建议约束                 |
| --------------- | ------------------------------- | ------------------------ |
| `caddy`         | HTTPS、压缩、反向代理           | 只发布 80/443            |
| `app`           | TanStack Start 应用与 API       | 约 1 GB 内存             |
| `media-worker`  | PostgreSQL 轮询、FFmpeg/FFprobe | 并发 1，约 2.5 GB 上限   |
| `postgres`      | 生产数据库                      | 约 2 GB 上限，独立持久卷 |
| `clamav`        | 上传病毒扫描                    | 约 2 GB 上限             |
| `migrate`       | 一次性数据库迁移                | Compose profile，不常驻  |
| `ops`           | 备份、恢复演练、R2 容量采集工具 | 独立镜像，不常驻         |
| `backup`        | 数据库备份上传                  | 独立备份 Bucket 凭证     |
| `capacity`      | R2 ListObjects 容量快照         | 每 30 分钟一次，不常驻   |
| `restore-check` | 隔离数据库恢复演练              | 只允许临时数据库         |

宿主机至少保留 1 GB 给操作系统、Docker、Caddy 和页缓存，配置 2-4 GB swap 作为故障缓冲； swap 不替代容量规划。

`media-worker` 使用同一仓库镜像但独立执行 `pnpm worker:media`，不得嵌入 `app` 进程。`app` 和 `media-worker` 共享 `/opt/staraigc/tmp/media/` 临时卷；该卷不得小于 20 GB，视频上传开始前必须保留请求体之外至少 8 GB 可用空间。Worker 转码并发固定为 1，API 视频上传全局并发固定为 1。

Worker 接收 `SIGTERM/SIGINT` 后停止领取新任务；当前轮处理结束后关闭数据库连接并以
状态码 0 退出。`stop_grace_period: 2h` 只用于给在途转码和补偿清理留时间，空闲
Worker 不应等待到强杀超时。

### 本地生产拓扑演练

仓库的 `compose.prodlike.yml` 用于在本地验证腾讯云 4C8G 目标拓扑，不连接或
修改远程服务器。默认使用 `linux/amd64`，仅将 Caddy 绑定到
`127.0.0.1:8080/8443`；PostgreSQL、ClamAV、Web 和 Worker 均不发布宿主机端口。

```bash
pnpm ops:local:smoke
```

该命令依次执行 Compose 配置校验、构建 Web/Worker/Tools/Ops 镜像、启动
PostgreSQL 和 ClamAV、运行 forward-only migration、启动 Web/Worker/Caddy，
最后对 Caddy 入口执行 Playwright Ops。容器保留以便查看日志，演练后执行：

```bash
pnpm ops:local:down
```

默认读取 `deploy/compose.env.example`，其中只有本地弱凭据且不含 R2 密钥。
`pnpm ops:local:smoke` 和 `pnpm ops:local:down` 会根据当前 worktree 的绝对路径生成稳定的
Compose project name、Web/Worker/Tools 镜像名和命名卷前缀；多个 worktree 可以并行运行。
Compose 不再为这些名称提供共享静态默认值，直接执行原始 Compose 命令时必须显式提供
`COMPOSE_PROJECT_NAME`、`APP_IMAGE`、`WORKER_IMAGE`、`TOOLS_IMAGE` 和 `OPS_IMAGE`。
本地示例的 `NODE_IMAGE` 使用 DaoCloud 镜像以避免 Docker Hub 在中国网络的超时；
`PNPM_REGISTRY` 使用可覆盖的国内 npm 镜像，Dockerfile 同时复用 BuildKit pnpm
下载缓存，避免偶发网络中断导致每次从零下载依赖。
正式发布由 CI 发布到 GHCR，所有业务与运维镜像只构建 `linux/amd64`；CVM 通过只读
GHCR 凭据拉取，不在服务器现场构建业务镜像。`PNPM_REGISTRY` 只影响 CI/本地构建，
生产运行时不依赖 npm Registry。
要演练真实 R2，创建不入库的环境文件并显式指定：

```bash
OPS_COMPOSE_ENV_FILE=/absolute/path/to/compose.env pnpm ops:local:smoke
```

4C8G 资源上限为：Web `900m/0.75 CPU`、Worker `2300m/1.75 CPU`、
PostgreSQL `1800m/0.75 CPU`、ClamAV `1900m/0.5 CPU`、Caddy `200m/0.25 CPU`。
内存合计约 7.1 GB，为宿主机、Docker 和页缓存保留约 0.9 GB；生产机仍应
配置 2-4 GB swap 作为故障缓冲。

本地演练默认不执行需要真实 R2 凭据的备份和容量采集；配置好隔离 R2 后可用
`OPS_LOCAL_OPS_SMOKE=true OPS_COMPOSE_ENV_FILE=/absolute/path/to/compose.env pnpm ops:local:smoke`
执行两个一次性 ops 服务。ClamAV 容器健康还必须包含基础库存在和 `daily.*` 病毒库在
`CLAMAV_DB_MAX_AGE_MINUTES` 窗口内更新；这仍不代替上传 API 的无害文件/EICAR/R2
补偿清理 smoke。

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
  release.env
  releases/
  bin/
  deploy/Caddyfile
  tmp/media/
  backups/
```

`.env.production` 权限为 `600`，不提交 Git。数据库密码、`AUTH_SECRET`、配置加密密钥和各 R2 凭证独立生成。

生产配置不由 GitHub Actions 注入。`deploy/cvm/config.env.example` 只保存区域、两个
Secrets Manager SecretId 和输出路径，CVM 通过绑定的 CAM 实例角色访问腾讯云凭据管理服务。
`scripts/cvm-pull-config.mjs` 拉取 runtime secret 与 ops secret，先校验生产配置，再以原子方式
替换权限 `600` 的 `.env.production`；校验失败保留旧文件，配置变化由 refresh service 决定是否
重启 Compose；如果配置已变化但重启失败，refresh service 返回非零并触发 `OnFailure`，不把失败
吞掉，并保留未更新的 `.env.production.applied.sha256`，下一次 refresh 会继续重试；只有重启
成功后才原子更新这个 marker。Secret 内容支持 JSON 键值对象或 `.env` 文本；脚本不会输出 Secret。GHCR token
单独写入权限 `600` 的 `.ghcr-token`，并要求 ops Secret 提供 `GHCR_USERNAME`；若 Secret 撤销 token，旧 token 文件会被删除。`release.env`
只保存四个镜像的 digest 引用，不保存应用凭据。SSR 读取 `VITE_APP_URL` 时优先使用运行时
`.env.production`，浏览器端仍使用构建期公开值；因此 CI 可以构建一次镜像，生产域名由 CVM
配置拉取注入，不会把 `localhost` 固定进生产 SSR 链路。
完整的无密钥 Secret 键模板见 [`runtime-secret.env.example`](../../deploy/cvm/runtime-secret.env.example)
和 [`ops-secret.env.example`](../../deploy/cvm/ops-secret.env.example)。模板只用于复制键名和
结构；真实 SecretString 只能写入 Tencent Secrets Manager，不能提交到 Git 或放入 GitHub
Environment。`DATABASE_URL` 中的密码必须先做 URL 编码，R2 backup 容量读取凭据与 PostgreSQL
备份写入凭据必须保持独立。
runtime/ops Secret 不得定义 `APP_IMAGE`、`WORKER_IMAGE`、`TOOLS_IMAGE` 或 `OPS_IMAGE`；
这四个值只能来自已校验的 release manifest/release.env。
生产 Secret 还必须显式设置 `CADDY_BIND_IP=0.0.0.0`、`CADDY_HTTP_PORT=80`、
`CADDY_HTTPS_PORT=443` 和 HTTPS 的 `R2_PUBLIC_DOMAIN`；这些值不能依赖本地演练默认值。

- 应用凭证可按最小权限访问公开和私有业务 Bucket，不能访问备份 Bucket。
- Worker 凭证只访问私有业务 Bucket。
- 备份凭证只向备份 Bucket 写入，不能访问业务 Bucket。
- 容量采集使用独立只读凭证分页列举三个 Bucket，不能写入或删除对象；该凭证只注入一次性 `capacity` 服务，不注入 Web 或 Worker。
- 应用运行时凭证不得删除备份。

媒体与留言新增配置必须通过 Compose Secret 或权限 `600` 的环境文件提供，至少包括公开 Bucket 域名、公开/私有 R2 Bucket 与凭证、播放 token 独立签名 Secret、ClamAV 地址、媒体临时目录、Turnstile secret/expected hostname，以及容量采集只读凭证。播放 token Secret 不复用 `AUTH_SECRET`，Turnstile secret 不下发浏览器。

## 容器镜像构建

`.github/workflows/backend-quality.yml` 是唯一 CI 和镜像构建 Workflow。它固定使用
Node `22.22.0`、pnpm `10.30.0` 和 PostgreSQL `16.10`，第三方 Action 固定到具体
commit SHA。Docker 构建显式传入 `DATABASE_PROVIDER=postgres`，使镜像中的 Drizzle
Schema 与生产 PostgreSQL 一致。

- Pull Request：通过 `pnpm verify` 后分别构建 `runner`、`worker`、`tools`、`ops`，但不登录
  Registry、不推送镜像。
- `main` Push：通过同一质量门禁后发布 App、Worker、Tools、Ops 四个镜像的
  `sha-<40 位 Git SHA>` 与 `main` 标签。
- `v*` Git Tag：通过同一质量门禁后为四个镜像发布 Git SHA 标签与同名版本标签。

发布镜像分别为 `ghcr.io/<owner>/<repository>-app`、`-worker`、`-tools` 和 `-ops`。CI
会上传每个镜像的 digest，并生成包含完整 Git SHA、平台和四个 OCI digest 的
`release-manifest.json` artifact。实际部署只使用 manifest 中的 digest 引用。
`.dockerignore`
排除 `.env` 和 `.env.*`
（仅保留无 Secret 的 `.env.example`）；Workflow 不读取 production Environment Secret。
生产环境文件只能由部署主机或 Compose 运行环境提供。

App 镜像只运行 Nitro Web 输出；Worker 镜像只运行 Media Worker；Tools 镜像只执行
一次性 Drizzle migration；Ops 镜像只执行备份、恢复演练和容量采集。App 镜像内置 `/health/live` Docker healthcheck；
`/health/ready` 仍必须由部署流程在注入真实运行时配置后检查。

## 网络与安全组

- TCP 80/443：公网开放。
- SSH：只允许管理员固定 IP，优先密钥登录。
- TCP 3000/5432/3310：不在安全组和宿主机公开。
- Caddy 自动维护 HTTPS 证书；中国大陆 CVM 公开域名需满足备案要求。

Compose 保留 `backend` 内部网络用于 PostgreSQL/ClamAV/应用间通信，并额外给需要访问
R2、邮件、支付或病毒库的服务接入无端口发布的 `egress` 网络。ClamAV 必须同时在
`backend` 和 `egress` 上，否则 `backend: internal: true` 会使 FreshClam 无法访问
`database.clamav.net`。安全组仍不得开放 3310。

上线前在主机和 ClamAV 容器内分别验证 DNS、TCP 443 和 HTTPS；病毒库卷为空时必须看到
FreshClam 完成首轮下载、`daily.*` 在 freshness 窗口内、容器进入 healthy，再执行无害文件
与 EICAR 上传验收。不能把本机已下载的病毒库当作 CVM 出网证明；无法出网时应先预置病毒库
并建立受控更新流程。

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

仓库提供三个不执行原地生产恢复的脚本：

- `scripts/backup-postgres.mjs`（`pnpm backup:postgres`）调用 `pg_dump --format=custom`，用 `pg_restore --list` 校验产物，计算 SHA-256，并使用独立 `BACKUP_R2_*` 凭据依次上传 dump、checksum 和 metadata，最后上传 `.complete` 提交标记到 `BACKUP_BUCKET/postgres/`；本地默认保留最近 3 份。脚本失败返回非零状态且不打印连接串或 Secret。
- `scripts/restore-check.mjs`（`pnpm backup:restore-check`）要求 `ALLOW_RESTORE_CHECK=true`、`BACKUP_FILE` 和临时 `RESTORE_DATABASE_URL`，执行 `pg_restore --exit-on-error --clean --if-exists`、`psql select 1`、`ANALYZE`，显式校验固定关键表集合，并对每张表执行精确 `COUNT(*)`。`NODE_ENV=production` 时硬拒绝执行。
- `scripts/restore-rehearsal.mjs`（`pnpm backup:restore-rehearsal`）只从备份 Bucket 选择同时具备 dump、`.sha256`、metadata 和 `.complete` 的最新完整备份集，下载 dump、`.sha256` 和 metadata，必须校验远端 sidecar 后再恢复；输出 SHA-256、Schema 版本、关键表统计和实际 RTO。`compose.prodlike.yml` 的 `restore-check` profile 提供隔离 PostgreSQL 容器；CVM 上用 `deploy/cvm/restore-rehearsal.sh` 触发，退出时只清理明确的恢复 volume 和临时下载文件。

备份脚本不读取应用 Bucket 凭据，也不自动连接生产数据库以外的目标。CVM systemd
通过 `staraigc-backup.timer` 每日执行备份，通过 `staraigc-capacity.timer` 每 30 分钟
执行容量采集；失败由 `OnFailure` 接入 `OPS_ALERT_WEBHOOK_URL`。R2 每日/每周保留策略
仍必须在 Bucket lifecycle 中配置并验收。演练保留不含 Secret 和业务正文的 evidence，
至少包含对象 Key、SHA-256、时间、Schema 版本、关键表行数和实际 RTO。

## CI 质量门禁

仓库的 `.github/workflows/backend-quality.yml` 负责质量门禁和 GHCR 持续交付，不自动
部署生产；生产发布仍需要授权管理员人工批准。

依赖安全门禁固定要求 `better-auth >=1.6.13`、`drizzle-orm >=0.45.2` 和 `uuid >=13.0.1`；lockfile
对仍在上游兼容范围内的传递依赖固定已修复版本，CI 使用
`pnpm audit --audit-level=high` 阻断 high/critical 漏洞。剩余 low/moderate
报告仍需持续跟踪，不通过降低审计等级或忽略 lockfile 解决。

当前 CI 自动执行：

1. `pnpm format:check`、`pnpm typecheck` 和 `pnpm test` 全量测试。
2. `pnpm test:toolchain` 单独执行 CVM 配置、digest manifest、x86_64 和 ops 镜像契约测试。
3. 在临时 PostgreSQL 16 Service 上执行全部 Drizzle migration 和 `drizzle-kit check`。
4. `pnpm audit --audit-level=high` 和 PostgreSQL 生产构建。
5. PR 的 App/Worker/Tools/Ops 四 target 镜像构建，或 main/tag 的四个 GHCR 镜像构建与推送；
   推送后聚合 digest 为 release manifest artifact，并从 GHCR 重新拉取四个
   `linux/amd64` digest 做发布后验证。

任一关键链路失败必须阻断发布。

当前 CI **没有**执行生产备份、备份恢复演练、真实账号 `integration:smoke`、ClamAV/R2
媒体 Smoke、CVM 部署或生产健康检查。这些步骤依赖部署环境、测试账号和外部服务，不能
用源码正则测试代替，也不能在 PR 中注入生产 Secret。

## GitHub 仓库设置

代码合并后仍需在 GitHub 网页端配置：

1. 为 `main` 创建 Ruleset 或 Branch Protection，要求 Pull Request，禁止 force push
   和删除分支。
2. 将 `CI / quality` 与四个 `CI / image-build` matrix 检查设为必需状态检查，要求分支
   为最新，禁止管理员或自定义角色绕过。
3. GHCR Package 继承仓库访问权限，并允许本仓库 Actions 使用 `GITHUB_TOKEN` 写入
   Package；当前 Workflow 不需要自定义 Registry Secret。
4. 创建 `production` Environment，启用 required reviewers、禁止 self-review，并按团队
   需要设置等待时间。当前仓库没有 CVM 部署 job；该 Environment 只被
   `production-readiness` 的外部 Smoke job 消费，不承担 CVM 配置下发。

当前 CI 只使用 GitHub 自动提供的 `GITHUB_TOKEN`。不得创建或向 PR 暴露数据库密码、
CVM SSH 私钥或生产应用 Secret。CVM 的 GHCR 只读 token 独立保存在权限 `600` 的 token
文件中；凭据管理服务的 CAM 实例角色只允许读取两个指定 SecretId。GitHub Environment
仍只用于人工触发的外部 Smoke 验收，不承担 CVM 配置下发。

## 生产发布与回滚

CI 全部通过只会发布 GHCR 镜像，不会自动部署生产。CVM 安装
`deploy/cvm/install.sh` 后，由授权管理员在主机上人工执行 `deploy.sh <完整 Git SHA>`；
脚本不接受短 SHA、分支名或 mutable tag：

1. 确认主机为 `x86_64`，Node 22、Docker Compose v2 已安装，GHCR 已用只读 token 登录。
   `install.sh` 会把安装时解析到的稳定 Node 绝对路径保存为权限 `600` 的
   `/opt/staraigc/node.path`；systemd、deploy、start、rollback 统一通过
   `/opt/staraigc/bin/node-run.sh` 调用它，不能依赖交互式 nvm 环境。
2. 从 CI 下载同一 SHA 的 `release-manifest.json` artifact，保存为
   `releases/<git-sha>.json`；manifest 必须是 `linux/amd64` 且包含四个 GHCR OCI digest。
3. `deploy.sh` 校验 manifest 并生成 `releases/<git-sha>.env`，只拉取 manifest 中的 digest，
   保留当前 `release.env` 不变。
4. 执行 `docker compose config --quiet` 和上线前 PostgreSQL 备份。
5. 运行一次性 migration，启动 Web/Worker/Caddy，检查 `/health/live` 和 `/health/ready`。
6. 执行已审核的业务 Smoke；全部通过后才把候选 release 提升为当前 release。
7. 失败时停止继续发布；Schema 兼容时执行 `rollback.sh <上一个完整 Git SHA>`，Schema
   不兼容时先按恢复预案恢复数据库，再启动上一版本镜像。
8. 首次发布成功后启用 `staraigc.service`，并在维护窗口执行一次主机重启，确认配置拉取、
   digest release、Compose 健康检查和三个运维 timer 均能恢复。

健康检查可直接请求：

```bash
curl --fail --silent --show-error https://<production-host>/health/live
curl --fail --silent --show-error https://<production-host>/health/ready
```

核心业务 Smoke 使用仓库现有 `pnpm integration:smoke`，由 production Environment 注入
`SMOKE_BASE_URL`、管理员/学员测试账号与密码；媒体 Smoke 还需显式设置
`INTEGRATION_MEDIA_SMOKE=true` 及媒体 fixture ID。完整变量和覆盖矩阵见
[`INTEGRATION.md`](./INTEGRATION.md)。任何命令返回非零都必须停止发布。

回滚使用主机保存的 digest release 记录，不重新解析 mutable tag，也不依赖 CI 仍保留 tag：

```bash
sudo /opt/staraigc/bin/rollback.sh <previous-40-character-git-sha>
```

脚本只切换 Web、Worker、Tools、Ops 的已记录 digest，并重新执行健康检查；不自动回滚
数据库。`compose.prodlike.yml` 已定义镜像变量和启动顺序，但生产凭据、域名、宿主机目录
与备份证明仍必须在目标 CVM 上单独验收。
若新 migration 与旧镜像不兼容，必须先停止写入，从上线前 custom-format 备份恢复数据库，
再启动上一镜像；forward-only migration 不能当作数据库回滚。

旧 `mg.staraigc.cn` 不是回滚目标。

## CD 外部阻塞

代码侧工具链已提供人工部署入口；以下仍是外部生产验收边界：

- 明确的 CVM 主机、受限 SSH 用户、部署目录、主机架构和 SSH host key 校验方式，并完成
  `install.sh`。
- CAM 实例角色、两个 Secrets Manager SecretId、GHCR 只读 token 和备份 Bucket lifecycle。
- 可机器验证的上线前备份状态，以及隔离恢复演练记录。
- production Environment 的审批人、生产 URL、专用 Smoke 账号与媒体 fixture。
- Caddy、腾讯云和 CDN playback token 日志脱敏验收。
- 首次发布后的 systemd enable/reboot 演练，以及备份、容量、配置刷新失败告警的真实接收证明。

当前不新增 GitHub SSH 部署 job：CI 的自动化边界保持为 GHCR 发布和 digest manifest，
CVM 端的 `deploy.sh`/`rollback.sh` 是人工批准后的执行入口。若将来改成 GitHub 手动部署，
仍必须绑定 `production` Environment，并只接受完整 Git SHA 或完整 OCI digest。

## 运维检查

- `docker compose ps --all`、各服务健康和 Docker 日志轮转。
- PostgreSQL volume、宿主机磁盘、连接数和备份恢复记录。
- 三个 R2 Bucket 分类容量、合计、80%/90% 阈值和备份 20 GB 预留。
- 容量快照 `collectedAt/stale`、30 分钟调度和采集失败告警；失败不得写入零值。
- Worker 心跳、待处理任务数、失败数和 ClamAV 病毒库更新时间。
- Caddy 证书续期、HTTPS 响应和腾讯云告警通知。
