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

宿主机至少保留 1 GB 给操作系统、Docker、Caddy 和页缓存，配置 2-4 GB swap 作为故障缓冲； swap 不替代容量规划。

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
- 应用运行时凭证不得删除备份。

## 网络与安全组

- TCP 80/443：公网开放。
- SSH：只允许管理员固定 IP，优先密钥登录。
- TCP 3000/5432/3310：不在安全组和宿主机公开。
- Caddy 自动维护 HTTPS 证书；中国大陆 CVM 公开域名需满足备案要求。

## 备份与恢复

- `RPO <= 24h`：每日执行 PostgreSQL custom-format 备份并上传独立备份 Bucket。
- `RTO <= 4h`：整机损坏后，能通过固定镜像、Compose、密钥、数据库备份和 R2 对象重建服务。
- 本地保留最近 3 份；R2 保留每日 14 份和每周 8 份，以 20 GB 备份预留为硬约束调整压缩和保留策略。
- 每月至少一次恢复演练到临时数据库，记录耗时和校验结果。
- 备份失败必须返回非零状态、写日志、生成 Dashboard 告警并发送邮件。

## CI 质量门禁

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
6. smoke test 通过后恢复写入；失败则自动停止继续发布，按预案回滚固定镜像和可逆迁移，必要时从上线前备份恢复。

旧 `mg.staraigc.cn` 不是回滚目标。

## 运维检查

- `docker compose ps --all`、各服务健康和 Docker 日志轮转。
- PostgreSQL volume、宿主机磁盘、连接数和备份恢复记录。
- 三个 R2 Bucket 分类容量、合计、80%/90% 阈值和备份 20 GB 预留。
- Worker 心跳、待处理任务数、失败数和 ClamAV 病毒库更新时间。
- Caddy 证书续期、HTTPS 响应和腾讯云告警通知。
