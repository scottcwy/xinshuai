# ADR-0001：在单台腾讯云 CVM 自部署 PostgreSQL

状态：accepted

生产数据库固定为 PostgreSQL，并与 API 一起运行在单台 4C8G 腾讯云 CVM 的 Docker Compose 中。选择自部署是当前成本和规模约束的结果；PostgreSQL 不暴露公网端口，使用独立持久卷、每日逻辑备份和 R2 异地副本。该方案接受单机故障域，后续只有在容量或可用性指标证明必要时才迁移到托管数据库。
