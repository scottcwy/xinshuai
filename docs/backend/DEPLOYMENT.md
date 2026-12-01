# 腾讯云单机部署

## 目标环境

- 腾讯云 CVM：4 核 CPU、8 GB 内存。
- Linux x86_64 或 arm64；部署前确认镜像架构。
- PostgreSQL：同机 Docker 自部署。
- S3-compatible object storage：公开资源、私有业务资源、备份三个隔离 Bucket，合计预算 100 GB；可使用 Cloudflare R2 或腾讯云 COS。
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

宿主机至少保留 1 GB 给操作系统、Docker、Caddy 和页缓存，配置 2-4 GB swap 作为故障缓冲； swap 不替代容量规划。

数据库备份与对象存储容量采集不是 Compose 长驻服务，`pnpm backup:postgres` 和 `pnpm storage:capacity` 由已审核的外部 scheduler/运维环境按周期调用。长驻 `media-worker` 内建每日作业会话及软删除媒体对象清理；通用附件、全局临时目录、stale processing 与心跳告警仍需外部调度。

`media-worker` 使用同一仓库镜像但独立执行 `pnpm worker:media`，不得嵌入 `app` 进程。`app` 和 `media-worker` 共享 `/opt/staraigc/tmp/media/` 临时卷；**临时卷所在文件系统不得小于 48 GB**（media-worker-size-budget-v1 §3.5：app 流式 5GB + Worker 源 5GB + HLS 输出按 16GB 余量覆盖 + 单一 free 门槛 21GB ≈ 47GB），且与 postgres/备份分盘或计入宿主机总量（4C8G CVM 默认盘需核实）。视频上传开始前必须保留请求体之外至少 16 GB 可用空间。Worker 转码并发固定为 1，API 视频上传全局并发固定为 1；Worker 每日 cleanup 会删除超过 24h 的临时目录残留，临时卷可用空间低于 21GB 时写 `capacity_threshold` 告警。

Worker 接收 `SIGTERM/SIGINT` 后**立即中止在途任务并收尾退出**：`runMediaWorkerProcess` 的 abort 传播到任务控制器，本地 ffmpeg 被杀（`MEDIA_WORKER_TIMEOUT`，不进入退避、允许其他 Worker 立即接管），随后清理 workDir、写回数据库并以状态码 0 退出；收尾为秒级。`stop_grace_period: 30m` 只留调度余量，不再等待在途转码跑完。

### 本地生产拓扑演练

仓库的 `compose.prodlike.yml` 用于在本地验证腾讯云 4C8G 目标拓扑，不连接或
修改远程服务器。默认使用 `linux/amd64`，仅将 Caddy 绑定到
`127.0.0.1:8080/8443`；PostgreSQL、ClamAV、Web 和 Worker 均不发布宿主机端口。

```bash
pnpm ops:local:smoke
```

该命令依次执行 Compose 配置校验、构建 Web/Worker/Tools 镜像、启动
PostgreSQL 和 ClamAV、运行 forward-only migration、启动 Web/Worker/Caddy，
最后对 Caddy 入口执行 Playwright Ops。容器保留以便查看日志，演练后执行：

```bash
pnpm ops:local:down
```

默认读取 `deploy/compose.env.example`，其中只有本地弱凭据且不含对象存储密钥。
本地 Docker 固定使用环境文件中的 `DOCKER_CONTEXT=desktop-linux`、
`COMPOSE_PROJECT_NAME=staraigc-prodlike`、Web/Worker/Tools 镜像名和
`COMPOSE_PULL_POLICY=never`，该策略同时约束 PostgreSQL、ClamAV、Caddy 和应用镜像；脚本会显式传递 `--context`、`--project-name` 和
`--env-file`，不根据 worktree 名称生成任何标识，也不支持多个 worktree 共享这套本地栈。
该 project 的 PostgreSQL 命名卷是固定的，切换 project 或环境文件会得到另一套数据库，
因此不得把开发环境的 `.env.development`、`.env.local` 或宿主机 `DATABASE_URL` 混入该命令。
脚本会拒绝宿主机对数据库、Docker context、Compose project、镜像、平台和对象存储变量的隐式覆盖；
直接执行原始 Compose 命令时也必须从同一份显式环境文件提供这些值。
本地示例的 `NODE_IMAGE` 使用 DaoCloud 镜像以避免 Docker Hub 在中国网络的超时；
`PNPM_VERSION`、`PNPM_REGISTRY`、`DATABASE_PROVIDER`、`BUILD_REVISION` 和
`VITE_APP_URL` 也必须由环境文件或 CI build args 显式提供，Dockerfile 不再提供隐式默认值。
`PNPM_REGISTRY` 按环境文件固定，Dockerfile 同时复用 BuildKit pnpm 下载缓存，避免偶发网络
中断导致每次从零下载依赖。
正式发布必须在 CI 中将已验证的 Node 22 多架构镜像同步到腾讯云 CCR，并将
`NODE_IMAGE` 替换为带 digest 的 CCR 地址；`PNPM_REGISTRY` 应替换为受控的企业
代理源或经过审核的镜像源。服务器不现场构建业务镜像。
要演练真实 R2 或腾讯 COS，创建不入库的环境文件并显式指定：

```bash
OPS_COMPOSE_ENV_FILE=/absolute/path/to/compose.env pnpm ops:local:smoke
```

4C8G 资源上限为：Web `900m/0.75 CPU`、Worker `2300m/1.75 CPU`、
PostgreSQL `1800m/0.75 CPU`、ClamAV `1900m/0.5 CPU`、Caddy `200m/0.25 CPU`。
ClamAV `0.5 CPU` 保持不动（media-worker-size-budget-v1 §4）：2MB/s 最坏速率假设在
0.5 核下现实可行，4C8G 合计 4.0 不破；若实测吞吐 <2MB/s，再提 CPU/扩容并更新资源表。
内存合计约 7.1 GB，为宿主机、Docker 和页缓存保留约 0.9 GB；生产机仍应
配置 2-4 GB swap 作为故障缓冲。

本地演练验证 ClamAV 容器健康，但不代替上传 API 的无害文件/EICAR/对象存储补偿
清理 smoke；这些仍需在配置真实 R2 的隔离预发环境验收。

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

`MEDIA_TEMP_HOST_PATH` 是宿主机 bind mount，容器镜像内的目录权限会被它覆盖。
在首次启动和更换宿主机目录后，必须按镜像运行用户 UID 初始化目录；当前 App 和
Worker 使用 UID `1001`，目录应保持仅所有者可读写执行：

```bash
sudo install -d -o 1001 -g 1001 -m 700 /opt/staraigc/tmp/media
sudo stat -c '%A %a %u:%g %n' /opt/staraigc/tmp/media
```

启动后应确认两个容器都能写入该目录；`/health/ready` 也会在目录不可写时返回
`503`，避免把上传功能已失效的实例视为就绪。

`.env.production` 权限为 `600`，不提交 Git。数据库密码、`AUTH_SECRET`、配置加密密钥和各 R2 凭证独立生成。

### 腾讯 COS S3 兼容配置

代码保留 `R2_*` 环境变量名以兼容现有部署，但运行时通过 AWS Signature V4
使用 COS 的真实 region。南京地域示例：

```text
R2_PUBLIC_BUCKET=<public-bucket-appid>
R2_PUBLIC_ENDPOINT=https://cos.ap-nanjing.myqcloud.com
R2_PUBLIC_DOMAIN=https://<public-bucket-appid>.cos.ap-nanjing.myqcloud.com
R2_PUBLIC_REGION=ap-nanjing
R2_PRIVATE_BUCKET=<private-bucket-appid>
R2_PRIVATE_ENDPOINT=https://cos.ap-nanjing.myqcloud.com
R2_PRIVATE_REGION=ap-nanjing
COS_BUCKET=<private-bucket-appid>
COS_REGION=ap-nanjing
COS_SECRET_ID=<server-only-secret-id>
COS_SECRET_KEY=<server-only-secret-key>
COS_STS_ENDPOINT=sts.tencentcloudapi.com
```

`R2_PUBLIC_DOMAIN` 只能填写已经允许公开读取的 COS 域名或 CDN 域名；私有
Bucket 不填写公开域名，访问继续使用应用生成的短时签名 URL。`R2_PUBLIC_ACCESS_KEY`
和 `R2_PRIVATE_ACCESS_KEY` 应使用最小权限的子账户密钥，不能把密钥提交到 GitHub
仓库或镜像。备份任务使用独立的 `R2_BACKUP_*` 凭证和 `R2_BACKUP_REGION`，不注入
Web/Worker。作业视频直传要求 `COS_BUCKET` 与 `R2_PRIVATE_BUCKET` 相同且同时配置
`COS_REGION`；缺失时接口返回 `503 COS_STS_UNAVAILABLE`，不会创建上传会话或媒体资产。
`COS_SECRET_ID/COS_SECRET_KEY` 仅由服务端读取，不能返回浏览器、写入日志或硬编码进源码。

- 应用凭证可按最小权限访问公开和私有业务 Bucket，不能访问备份 Bucket。
- Worker 凭证只访问私有业务 Bucket。
- 备份凭证只向备份 Bucket 写入，不能访问业务 Bucket。
- 容量采集使用独立只读凭证分页列举三个 Bucket，不能写入或删除对象；该凭证只注入一次性 `storage:capacity` 命令，不注入 Web 或 Worker。
- 应用运行时凭证不得删除备份。

媒体与留言新增配置必须通过 Compose Secret 或权限 `600` 的环境文件提供，至少包括公开 Bucket 域名、公开/私有 R2 Bucket 与凭证、播放 token 独立签名 Secret、ClamAV 地址、媒体临时目录，以及容量采集只读凭证。播放 token Secret 不复用 `AUTH_SECRET`。留言防刷为服务端内置（限流 + 去重 + 蜜罐），无外部服务依赖，无需 Secret。

### COS CAM 权限

`COS_SECRET_ID/COS_SECRET_KEY` 对应的服务端 CAM 子账号只需要调用 STS
`GetFederationToken`（CAM Action `sts:GetFederationToken`）。长期身份不下发浏览器，
也不使用备份 Bucket 凭证。STS 返回的临时身份只允许以下上传动作，并且资源只能是
一个私有业务 Bucket 中的一个服务端生成 Object Key：

```text
cos:PutObject
cos:InitiateMultipartUpload
cos:ListMultipartUploads
cos:ListParts
cos:UploadPart
cos:CompleteMultipartUpload
cos:AbortMultipartUpload
```

策略资源不得使用整个 Bucket、通配符或 `R2_BACKUP_*` Bucket；应用 confirm/HEAD 使用
单独的 `R2_PRIVATE_*` S3-compatible 凭证。CAM 策略在腾讯云控制台由授权管理员配置，
本仓库只提供校验和说明，不直接修改控制台。

### 视频直传 CORS 与请求边界

新视频 API 只接收 authorize/confirm/cancel 的 JSON；视频字节必须由浏览器直接
发送到 COS Multipart Upload，不能经过 Caddy、App 或 Worker 的 HTTP 请求体。旧图片、
普通附件和迁移期兼容视频入口仍按各自的既有 multipart 契约运行，新视频前端不得调用
旧视频入口。

私有业务 Bucket 的 COS CORS 必须按部署域名精确配置，生产主站至少为
`https://sseeaai.com`；若管理后台使用独立域名，逐个显式加入，不使用 `*`。允许方法为
`GET, HEAD, POST, PUT, DELETE, OPTIONS`，允许请求头至少覆盖
`Content-Type, Content-Length, Origin, Authorization, X-Cos-*, X-Amz-*`，暴露
`ETag, x-cos-request-id`。CORS 配置必须在 COS 控制台或受审计的基础设施配置中完成，
并用实际域名执行一次浏览器 Multipart Upload smoke。

直传与应用私有对象访问必须指向同一业务 Bucket 和地域：
`COS_BUCKET == R2_PRIVATE_BUCKET`、`COS_REGION == R2_PRIVATE_REGION`，且地域必须与
`R2_PRIVATE_ENDPOINT` 的 COS endpoint 一致。缺少或不一致时 authorize 返回
`503 COS_STS_UNAVAILABLE`，不得创建资产或上传会话。

## 容器镜像构建

仓库级 GitHub Actions 当前已停用（2026-12-01 回读 `enabled=false`）。因此 push、定时与手动 Workflow 都不会执行，推送代码不会自动构建或发布 GHCR 镜像。Workflow 文件保留，仅描述重新启用后的预定执行流程；不能把文件存在当作门禁通过。当前交付边界见 [交付基线](../specs/delivery-baseline-v1.md)。

`.github/workflows/backend-quality.yml` 定义 CI 和镜像构建流程；另有 Playwright 和生产验收 Workflow。它固定使用
Node `22.22.0`、pnpm `10.30.0` 和 PostgreSQL `16.10`，第三方 Action 固定到具体
commit SHA。Docker 构建显式传入 `DATABASE_PROVIDER=postgres`，使镜像中的 Drizzle
Schema 与生产 PostgreSQL 一致。

- Pull Request：通过 `pnpm verify` 后分别构建 `runner`、`worker`、`tools`，但不登录
  Registry、不推送镜像。
- `main` Push：通过同一质量门禁后发布 App、Worker、Tools 三个镜像的
  `sha-<40 位 Git SHA>` 与 `main` 标签。
- `v*` Git Tag：通过同一质量门禁后为三个镜像发布 Git SHA 标签与同名版本标签。

镜像构建必须将目标标识作为 `BUILD_REVISION` build arg 传入；当前 CI 使用完整的
`github.sha`。运行时的 `GET /health/version` 只读返回该值，不能由应用请求或用户输入
修改。若部署改用 image tag 或 OCI digest，必须在运行环境将同一个完整值作为
`BUILD_REVISION` 注入，并在 readiness workflow 的 `target_revision` 中使用同一值。

发布镜像分别为 `ghcr.io/<owner>/<repository>-app`、`-worker` 和 `-tools`。实际部署
应记录三个构建输出中的 OCI digest，并优先按 digest 固定运行版本。`.dockerignore`
排除 `.env` 和 `.env.*`
（仅保留无 Secret 的 `.env.example`）；Workflow 不读取 production Environment Secret。
生产环境文件只能由部署主机或 Compose 运行环境提供。

App 镜像只运行 Nitro Web 输出；Worker 镜像只运行 Media Worker；Tools 镜像只执行
一次性 Drizzle migration。

发布镜像不携带仓库源码，`docs/specs/server-source-isolation-v1.md` 是这条契约的
权威规格：`worker` 只运行构建期打包的 `dist/worker/media.mjs`（`scripts/build-worker.mjs`），
`tools` 只保留 `drizzle/` 迁移文件、`drizzle.config.prod.mjs`、备份客户端与独立运维脚本，
两者都不含 `src/`、`tests/`、`tsconfig.json`。Dockerfile 已提供包含完整源码的 `quality`
target（`--target quality`），不作为发布镜像推送；但 `compose.prodlike.yml` 的 migrate 仍构建 `tools`，`scripts/backend-test.mjs` 仍依赖其中的源码与 TS 脚本，两者尚未适配。不能将生产 Tools 作为完整源码测试容器，也不能直接用其执行 `pnpm rbac:init`、`pnpm ai-hot:sync` 或源码版 `pnpm db:migrate`；迁移应使用其默认 CMD 与 `drizzle.config.prod.mjs`。
`scripts/verify-image-no-source.mjs` 是发布门禁，扫描镜像内非 `node_modules` 的
`.ts`/`.tsx`/`.mts` 与 `src/`、`tests/`、`docs/`，命中即失败；
`scripts/local-image-publish.sh` 在推送前强制执行该门禁。App 镜像内置 `/health/live` Docker healthcheck；
`/health/ready` 仍必须由部署流程在注入真实运行时配置后检查。

## 网络与安全组

- TCP 80/443：公网开放。
- SSH：只允许管理员固定 IP，优先密钥登录。
- TCP 3000/5432/3310：不在安全组和宿主机公开。
- Compose 中 `app`、`media-worker` 和一次性 `migrate` 服务必须连接可出网的
  `egress` 网络，以访问 COS/R2；`postgres` 和 `clamav` 只连接 `backend` internal
  网络，Caddy 仍是唯一公网入口。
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
- `GET /health/version` 只读返回 `{ "revision": "<BUILD_REVISION>" }`，并设置
  `Cache-Control: no-store`；`BUILD_REVISION` 缺失时返回 `503` 和 `revision: null`。
  production-readiness 必须将该值与目标 Git SHA、镜像 tag 或 OCI digest 完全比较，
  缺失或不一致都阻断发布。

## 备份与恢复

- `RPO <= 24h`：每日执行 PostgreSQL custom-format 备份并上传独立备份 Bucket。
- `RTO <= 4h`：整机损坏后，能通过固定镜像、Compose、密钥、数据库备份和 R2 对象重建服务。
- 本地保留最近 3 份；R2 保留每日 14 份和每周 8 份，以 20 GB 备份预留为硬约束调整压缩和保留策略。
- 每月至少一次恢复演练到隔离临时数据库，并在重大数据库迁移上线前额外执行；绝不原地覆盖生产库。
- 演练记录固定包含备份对象 Key、SHA-256、开始/完成时间、实际 RTO、Schema 版本、关键表行数和只读 Smoke 结果；验收保持 `RPO <= 24h`、`RTO <= 4h`。
- 备份失败必须返回非零状态、写日志、生成 Dashboard 告警并发送邮件。

仓库提供两个不执行生产恢复的脚本：

- `scripts/backup-postgres.mjs`（`pnpm backup:postgres`）调用 `pg_dump --format=custom`，用 `pg_restore --list` 校验产物，再使用独立 `R2_BACKUP_*` 凭据上传到 `R2_BACKUP_BUCKET/postgres/`；本地默认保留最近 3 份。旧的 `BACKUP_R2_*` 和 `BACKUP_BUCKET` 仅作为部署迁移兼容项。脚本失败返回非零状态且不打印连接串或 Secret。
- `scripts/restore-check.mjs`（`pnpm backup:restore-check`）要求 `ALLOW_RESTORE_CHECK=true`、`BACKUP_FILE` 和临时 `RESTORE_DATABASE_URL`，先列出归档，再执行 `pg_restore --exit-on-error` 和 `psql select 1`。`NODE_ENV=production` 时硬拒绝执行；演练完成后由运维删除临时数据库和凭据。

备份脚本不读取应用 Bucket 凭据，也不自动连接生产数据库以外的目标。仓库当前没有 backup 或 capacity 的长驻 Compose 服务；这些脚本是一次性命令，生产每日备份、30 分钟容量采集、通用附件与全局临时目录清理、失败告警和邮件通知必须由已审核的外部 scheduler/运维环境接线。`media-worker` 自身负责每日作业会话及软删除媒体对象清理。演练结束后删除临时数据库和凭据，但保留不含 Secret 和业务正文的演练证据；在真实调度和恢复证据形成前，不得宣称备份运维闭环已完成。

## CI 质量门禁

仓库的 `.github/workflows/backend-quality.yml` 负责质量门禁和 GHCR 持续交付，不自动
部署生产；生产发布仍需要授权管理员人工批准。

依赖安全门禁固定要求 `better-auth >=1.6.13`、`drizzle-orm >=0.45.2` 和 `uuid >=13.0.1`；lockfile
对仍在上游兼容范围内的传递依赖固定已修复版本，CI 使用
`pnpm audit --audit-level=high` 阻断 high/critical 漏洞。剩余 low/moderate
报告仍需持续跟踪，不通过降低审计等级或忽略 lockfile 解决。

Workflow 定义以下分阶段流程（仓库 Actions 停用期间不执行）：

1. 在临时 PostgreSQL 16 Service 上执行 `pnpm db:verify`，随后执行 `pnpm rbac:init`。
2. 执行 PostgreSQL 生产构建 `pnpm build`。
3. 执行不收集 `tests/backend/**` 的可移植测试 `pnpm test`。
4. 通过固定 `desktop-linux` Docker context 执行 `pnpm test:backend`；runner 在每个
   backend 文件前独立 reset schema、migration、RBAC 和 actor seed。
5. 执行 `pnpm audit --audit-level=high`。
6. PR 的 App/Worker/Tools 三 target 镜像构建，或 main/tag 的三个 GHCR 镜像构建与推送。

`.github/workflows/playwright-quality.yml` 另行在 PR 和 `main` push 上执行
`pnpm test:e2e`；该 Workflow 的 `playwright-quality / public-pages` 检查应纳入
`main` 的 required checks。仓库文件只能证明 Workflow 存在、触发条件和失败行为，不能
证明 GitHub Ruleset/Branch Protection 已实际配置；上线前仍需在仓库设置页核对。

任一关键链路失败必须阻断发布。

PR/main 的 backend quality gate **没有**执行生产备份、备份恢复演练、真实账号
`integration:smoke`、ClamAV/R2 媒体 Smoke、CVM 部署或生产健康检查。后两项由手动
`production-readiness` Workflow 在选定 Environment 中执行；这些步骤依赖部署环境、
测试账号和外部服务，不能用源码正则测试代替，也不能在 PR 中注入生产 Secret。

## GitHub 仓库设置

代码合并后仍需在 GitHub 网页端配置：

1. 为 `main` 创建 Ruleset 或 Branch Protection，要求 Pull Request，禁止 force push
   和删除分支。
2. 将 `CI / quality`、三个 `CI / image-build` matrix 检查，以及
   `playwright-quality / public-pages` 设为必需状态检查，要求分支为最新，禁止管理员
   或自定义角色绕过。
3. GHCR Package 继承仓库访问权限，并允许本仓库 Actions 使用 `GITHUB_TOKEN` 写入
   Package；当前 Workflow 不需要自定义 Registry Secret。
4. 创建 `staging`/`production` Environment，按环境启用 required reviewers、禁止
   self-review，并按团队需要设置等待时间。`.github/workflows/production-readiness.yml`
   的手动 `workflow_dispatch` 会消费所选 Environment，但只执行部署黑盒和真实依赖
   smoke，不自动部署。每个被测 Environment 必须配置 `OPS_BASE_URL`、管理员/学员/教师
   smoke 凭据和课程/提交/媒体 fixture Variables；运行时输入 `target_revision` 必须与
   `/health/version` 的 `BUILD_REVISION` 完全一致。完整名称见
   [`OPERATIONS_ACCEPTANCE.md`](./OPERATIONS_ACCEPTANCE.md)。

当前 CI 只使用 GitHub 自动提供的 `GITHUB_TOKEN`。不得创建或向 PR 暴露数据库密码、
CVM SSH 私钥或生产应用 Secret。后续实现 CVM 部署前，必须先明确并评审 SSH 用户、主机、
部署目录、Compose 文件、镜像变量、备份成功证明、生产 URL、Smoke 测试账号和日志脱敏
验收；届时再为这些确定的输入建立 Environment Secret/Variable，不能提前猜命名或值。

## 生产发布与回滚

CI 全部通过只会发布 GHCR 镜像，不会自动部署生产。仓库已有本地验证的
`compose.prodlike.yml` 和 Caddy 配置，但没有受审计的 CVM SSH 入口、服务器部署目录、
生产环境文件或备份状态 API，因此没有安全可靠的
`workflow_dispatch` 部署 job。授权管理员只能在仓库外既有且已审核的运维流程中：

1. 公告维护窗口并停止新写入。
2. 执行上线前完整备份并验证可读。
3. 记录当前三个镜像 digest，拉取目标 `sha-<40 位 Git SHA>` 镜像，并核对 digest。
4. 在已审核的 Compose 配置中执行 `docker compose config --quiet`。
5. 运行一次性迁移，启动应用并检查 `/health/live` 和 `/health/ready`。
6. 启动 Worker，验证心跳，执行关键 smoke test。
7. smoke test 通过后恢复写入；失败则自动停止继续发布。若 schema 兼容则回滚固定镜像；
   若 schema 不兼容则按备份恢复预案回滚数据库后再启动上一版本镜像。

健康检查可直接请求：

```bash
curl --fail --silent --show-error https://<production-host>/health/live
curl --fail --silent --show-error https://<production-host>/health/ready
curl --fail --silent --show-error https://<production-host>/health/version
```

发布验收还必须将第三条返回的 `revision` 与本次输入的完整 Git SHA、镜像 tag 或 OCI
digest 比较；缺失或不一致时 `production-readiness` 失败。

核心业务 Smoke 使用仓库现有 `pnpm integration:smoke`，由 production Environment 注入
`SMOKE_BASE_URL`、管理员/学员测试账号与密码；媒体 Smoke 还需显式设置
`INTEGRATION_MEDIA_SMOKE=true` 及媒体 fixture ID。完整变量和覆盖矩阵见
[`INTEGRATION.md`](./INTEGRATION.md)。任何命令返回非零都必须停止发布。

回滚首先拉取上次发布记录中的不可变镜像：

```bash
docker pull ghcr.io/<owner>/<repository>-app:sha-<previous-git-sha>
docker pull ghcr.io/<owner>/<repository>-worker:sha-<previous-git-sha>
docker pull ghcr.io/<owner>/<repository>-tools:sha-<previous-git-sha>
```

然后由已审核的服务器环境文件通过 `DOCKER_CONTEXT`、`COMPOSE_PROJECT_NAME`、
`APP_IMAGE`、`WORKER_IMAGE`、`TOOLS_IMAGE` 和 `COMPOSE_PULL_POLICY` 把三个服务切回对应
digest。`compose.prodlike.yml` 已定义镜像变量和启动顺序，但生产凭据、域名、
宿主机目录与备份证明仍必须在目标 CVM 上单独验收。
若新 migration 与旧镜像不兼容，必须先停止写入，从上线前 custom-format 备份恢复数据库，
再启动上一镜像；forward-only migration 不能当作数据库回滚。

旧 `mg.staraigc.cn` 不是回滚目标。

## CD 外部阻塞

以下条件补齐前，GHCR 是本仓库自动化边界：

- 明确的 CVM 主机、受限 SSH 用户、部署目录、主机架构和 SSH host key 校验方式。
- 可机器验证的上线前备份状态，以及隔离恢复演练记录。
- production Environment 的审批人、生产 URL、专用 Smoke 账号与媒体 fixture。
- Caddy、腾讯云和 CDN playback token 日志脱敏验收。

补齐后才应新增 `workflow_dispatch` 部署：输入必须是完整 Git SHA 或 OCI digest，job 必须绑定
`production` Environment，并按“备份确认 -> migration -> Web -> live/ready -> Worker ->
Smoke”的顺序失败即停。当前不自动化这些步骤是有意的安全边界。

## 运维检查

- `docker compose ps --all`、各服务健康和 Docker 日志轮转。
- PostgreSQL volume、宿主机磁盘、连接数和备份恢复记录。
- 三个 R2 Bucket 分类容量、合计、80%/90% 阈值和备份 20 GB 预留。
- 容量快照 `collectedAt/stale`、30 分钟调度和采集失败告警；失败不得写入零值。
- 仓库提供的 `storage:capacity` 只执行一次采集；检查生产 scheduler 是否确实每 30 分钟调用，并确认失败不会覆盖旧快照。
- Worker 心跳、待处理任务数、失败数和 ClamAV 病毒库更新时间。
- Caddy 证书续期、HTTPS 响应和腾讯云告警通知。
