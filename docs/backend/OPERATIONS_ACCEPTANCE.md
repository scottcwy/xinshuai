# 生产运维验收

运维验收与功能回归分开。`pnpm test:e2e` 继续负责本地页面质量；
`pnpm test:ops` 只对已部署环境做无写入的黑盒检查，不启动本地 Web
服务，不连接数据库，也不依赖教师或课程页面的 DOM 结构。

## 验收分层

| 层级           | 执行时机                  | 自动验收                                                   | 不能替代的证据                    |
| -------------- | ------------------------- | ---------------------------------------------------------- | --------------------------------- |
| PR 质量门禁    | 每个 PR                   | 单测、类型、构建、依赖审计、响应式/CLS                     | 部署环境的 TLS、R2、ClamAV 和日志 |
| 部署黑盒门禁   | 预发/生产发布前           | TLS 证书、HSTS、安全头、`live/ready`、错误页脱敏、公开入口 | 数据库可恢复性和外部日志内容      |
| 真实依赖 smoke | GitHub Environment 审批后 | Cookie 身份、权限、真实 R2 签名播放、附件授权              | ClamAV 恶意样本拒绝及清理         |
| 发布演练       | 每月及重大迁移前          | 迁移副本、备份恢复、回滚决策                               | 实际 RPO/RTO 和负责人签字         |

## Playwright Ops

本地对预发环境执行：

```bash
OPS_BASE_URL=https://staging.example.com pnpm test:ops
```

只有本地 Compose 演练允许 HTTP：

```bash
pnpm ops:local:smoke
```

该命令使用 `compose.prodlike.yml` 构建和启动 4C8G 资源预算下的完整本地拓扑；
它会按当前 worktree 隔离 Compose project、应用镜像和命名卷，
再以 `OPS_BASE_URL=http://127.0.0.1:8080` 和 `OPS_ALLOW_HTTP=true` 执行黑盒检查。

HTTP 开关不得配置到 `staging` 或 `production` GitHub Environment。

`.github/workflows/production-readiness.yml` 只能手动触发，并绑定 GitHub
Environment 的审批规则。每个环境必须配置：

- Variable `OPS_BASE_URL`。
- Secrets `INTEGRATION_ADMIN_EMAIL`、`INTEGRATION_ADMIN_PASSWORD`、
  `INTEGRATION_LEARNER_EMAIL`、`INTEGRATION_LEARNER_PASSWORD`。
- Variables `INTEGRATION_VIDEO_ASSET_ID`、
  `INTEGRATION_SUBMISSION_ATTACHMENT_ID`；对应对象必须是专用、可重复读取的
  smoke fixture。
- 如要验收公开案例播放，再配置 `INTEGRATION_PORTFOLIO_CASE_ID`。

## CVM 工具链

生产主机只支持 `x86_64`。安装前执行 `deploy/cvm/install.sh`，并确认 Docker、Compose
v2 和 Node 22 已安装。安装器会把稳定的 Node 绝对路径保存为权限 `600` 的
`/opt/staraigc/node.path`，宿主机脚本和 systemd 均通过 `bin/node-run.sh` 调用，不能依赖
交互式 nvm 环境。`/etc/staraigc/config.env` 只保存腾讯云区域、runtime/ops
SecretId 和输出路径，权限为 `600`；CVM 实例角色只允许读取这两个 SecretId。

配置拉取由 `staraigc-config.service` 执行，成功后生成 `/opt/staraigc/.env.production`；
配置变化由 `staraigc-config-refresh.timer` 每 6 小时检查，拉取失败不得重启业务；配置变化
后的业务重启失败必须返回非零并触发 `OnFailure`，不能静默成功。主机用
`/opt/staraigc/.env.production.applied.sha256` 记录最后一次成功应用的 hash；重启失败时 marker
不更新，下一次 timer 必须再次尝试。
GHCR token 单独保存为 `/opt/staraigc/.ghcr-token`，权限为 `600`，只授予 package read。

镜像发布仍只发生在 GHCR。人工发布执行：

```bash
sudo /opt/staraigc/bin/ghcr-login.sh
# 将 CI 的 release-manifest.json artifact 保存为 /opt/staraigc/releases/<sha>.json
sudo /opt/staraigc/bin/deploy.sh <40-character-git-sha>
```

发布脚本固定检查 `uname -m=x86_64` 和 Node 22，从 manifest 校验四个 `linux/amd64` OCI
digest 后拉取；它先备份，再 migration、健康检查和 Smoke。`release.env` 与 `releases/`
不包含 Secret。
回滚只接受已记录的完整 Git SHA：

```bash
sudo /opt/staraigc/bin/rollback.sh <previous-40-character-git-sha>
```

systemd 任务为每日 PostgreSQL 备份和每 30 分钟 R2 容量采集。启用前确认配置拉取、当前
release 和 `systemctl status staraigc.service` 均正常，然后执行：

```bash
sudo systemctl enable staraigc.service
sudo systemctl enable --now staraigc-config-refresh.timer staraigc-backup.timer staraigc-capacity.timer
```

首次发布后必须在维护窗口重启一次 CVM，确认配置、当前 digest release、Compose 健康检查
和上述 timer 均能自动恢复。

备份会依次上传 dump、SHA-256、metadata，最后上传 `.complete` 标记；恢复演练只接受同时存在
这四个对象的完整备份集，使用 `restore-check` profile 的隔离 PostgreSQL，不能连接生产库作为
恢复目标，`restore-rehearsal.sh` 会收口临时 volume。
备份/容量/配置/应用任务失败通过 `OnFailure` 接入生产告警；`OPS_ALERT_WEBHOOK_URL` 在
生产必须配置并验证实际到达，未配置时只能本地记录，不能算告警闭环。

## 仍然阻断发布的项目

Playwright 通过不代表下列项目已通过：

1. **教师对象权限**：必须有两个教师和两门隔离课程的负向集成测试，证明教师
   不能读写未绑定课程、他人提交和私有媒体。当前 smoke 只覆盖 admin/learner，
   不能替代这项证据。
2. **ClamAV 真实 smoke**：需要一个专用上传 fixture，分别提交无害文件和
   EICAR 样本，验证无害文件进入 `ready`、EICAR 被拒绝、R2 无残留对象、
   临时文件被清理。在实现确定性清理前，不在生产自动运行。
3. **Playback 外部日志**：需要日志平台的只读查询通道。使用一枚专用 canary
   token 请求 manifest 后，必须在 Caddy、宿主机、CDN/WAF 和错误上报中证明原 token
   为零命中，且只出现 `[REDACTED]`。
4. **迁移副本演练**：必须在脱敏的生产副本上执行 `pnpm db:migrate`，不能用
   空库迁移代替。
5. **恢复演练**：必须从真实备份 Bucket 取得最新 dump，在临时 PostgreSQL
   执行 `ALLOW_RESTORE_CHECK=true pnpm backup:restore-check`，记录 SHA-256、固定关键表的精确行数和实际 RTO。
   上述任一项缺少证据时，发布状态仍为不通过。

## 已在本地闭环的部署基线

- `compose.prodlike.yml` 已提供 Caddy、Web、独立 Media Worker、PostgreSQL、
  ClamAV 和一次性 migration 服务，并按 4 核 8 GB 设置资源上限。
- Dockerfile 已提供相互独立的 Web、Worker、Tools 和 Ops target；Web/Worker 镜像均包含
  FFmpeg/FFprobe，Worker 不再伪装为 Web 进程。
- Caddy 是唯一发布宿主机端口的服务；本地默认只绑定 loopback，生产只应开放
  TCP 80/443。Playback manifest 路径不写入 Caddy access log。
- `pnpm ops:local:smoke` 会执行真实容器构建、空库 migration、服务健康检查和
  Playwright Ops；设置 `OPS_LOCAL_OPS_SMOKE=true` 且提供隔离 R2 凭据时，还会真实执行
  backup/capacity 一次性服务。该结果证明部署基线可运行，但不替代上述真实外部依赖与生产数据证据。
