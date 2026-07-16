# 腾讯云单机部署

## 目标环境

- 腾讯云 CVM：4 核 CPU、8 GB 内存。
- Linux x86_64 或 arm64；部署前必须确认镜像架构。
- Cloudflare R2：公开资源 Bucket 与私有资源 Bucket，合计约 100 GB。
- PostgreSQL：同机 Docker 自部署。
- 公网入口：Caddy，仅开放 TCP 80/443 和受限来源的 SSH。

## Docker Compose 服务

| 服务           | 责任                            | 建议约束                 |
| -------------- | ------------------------------- | ------------------------ |
| `caddy`        | HTTPS、压缩、反向代理           | 仅服务发布 80/443        |
| `app`          | TanStack Start API 和管理后台   | 约 1 GB 内存             |
| `media-worker` | PostgreSQL 轮询、FFmpeg/FFprobe | 并发 1，约 2.5 GB 上限   |
| `postgres`     | 生产数据库                      | 约 2 GB 上限，独立持久卷 |
| `clamav`       | 上传病毒扫描                    | 约 2 GB 上限             |
| `migrate`      | 一次性数据库迁移                | Compose profile，不常驻  |

内存约束用于防止单个服务拖死整机，不要求把 8 GB 全部分完。宿主机应保留至少 1 GB 给操作系统、Docker、Caddy 和页缓存，并配置 2-4 GB swap 作为故障缓冲；swap 不能替代内存容量规划。

## PostgreSQL 初始配置

针对 4C8G 单机的保守起点：

```text
max_connections = 30
shared_buffers = 512MB
effective_cache_size = 2GB
work_mem = 8MB
maintenance_work_mem = 128MB
wal_compression = on
```

应用连接池总上限建议 `10`。PostgreSQL 只监听 Docker 网络，不映射宿主机 `5432`。数据库数据目录使用独立 Docker volume，并在升级前执行备份和迁移检查。

## 目录

```text
/opt/staraigc/
  compose.yaml
  .env.production
  Caddyfile
  postgres/
  tmp/media/
  backups/
```

`.env.production` 权限设为 `600`，不得提交 Git。公开和私有 Bucket 使用独立配置项；R2 Access Key、数据库密码、AUTH_SECRET 和配置加密密钥分别生成，不复用。R2 Token 遵循最小权限，应用可写两个 Bucket，Worker 只需访问私有 Bucket。

## 网络和安全组

- TCP 80/443：公网开放。
- SSH：只允许管理员固定 IP，优先密钥登录。
- TCP 3000/5432/3310：不在安全组和宿主机公开。
- 域名必须解析到 CVM，Caddy 自动申请 HTTPS 证书。
- 中国大陆 CVM 使用的公开域名需要满足备案要求。

## 发布顺序

1. 备份 PostgreSQL 并确认 R2 可用。
2. 拉取固定版本镜像，不在生产服务器临时构建。
3. `docker compose config --quiet` 校验配置。
4. 启动 `postgres` 和 `clamav`，等待健康检查。
5. 运行一次性 `migrate`。
6. 启动 `app`，验证 `/health/live` 和 `/health/ready`。
7. 启动 `media-worker`，验证心跳。
8. 启动或重载 Caddy，验证 HTTPS 和关键业务接口。

Docker Hub 在大陆网络可能不稳定，业务镜像优先推送腾讯云 CCR。PostgreSQL、ClamAV 和 Caddy 镜像固定版本，不使用漂移的 `latest`。

## 备份

- 每日执行 `pg_dump --format=custom`，压缩后上传 R2。
- 本地保留最近 3 份，R2 保留每日 14 份和每周 8 份。
- 每月至少执行一次恢复演练到临时数据库。
- 私有 R2 Bucket 开启版本控制或等价保护时，仍需配置生命周期，避免 100 GB 被旧版本耗尽。
- 备份任务失败必须产生非零退出码并写日志。

## 恢复目标

第一版目标：数据库最近一次成功日备份可恢复，R2 正式媒体对象不依赖 CVM 本地磁盘。服务器完全损坏时，应能在新 CVM 上通过 Compose、环境变量、数据库备份和 R2 对象重建服务。

## 运维检查

- `docker compose ps --all`
- PostgreSQL volume 和宿主机磁盘使用率。
- 两个 R2 Bucket 的分类容量、合计容量及 80%/90% 阈值。
- Worker 心跳、待处理任务数和失败任务数。
- ClamAV 病毒库更新时间。
- Caddy 证书续期和 HTTPS 响应。
- 数据库备份时间、大小和恢复演练记录。
