# 架构决策记录

ADR 只记录难以逆转、存在真实权衡且仅看代码无法理解原因的决策。状态使用 `proposed`、`accepted`、`deprecated` 或 `superseded by ADR-NNNN`。

## 已接受决策

- [ADR-0001：在单台腾讯云 CVM 自部署 PostgreSQL](./0001-self-host-postgresql.md)
- [ADR-0003：单机 FFmpeg Worker、PostgreSQL 轮询与 R2 媒体存储](./0003-single-node-media-pipeline.md)
- [ADR-0004：官网不承载课程在线支付](./0004-no-public-course-payment.md)
- [ADR-0006：废弃旧后台兼容并统一 Cookie API](./0006-cookie-only-admin-api.md)
- [ADR-0007：R2 使用三个权限隔离 Bucket](./0007-three-isolated-r2-buckets.md)
- [ADR-0008：当前用户有效权限使用 `/api/me` 投影](./0008-current-user-effective-permissions.md)
- [ADR-0009：服务端媒体入口与 scoped 访问授权](./0009-media-ingress-and-scoped-access.md)
- [ADR-0010：结构化公开内容与持久化容量快照](./0010-structured-public-content-and-capacity-snapshots.md)

## 已被替代决策

- [ADR-0002：统一 better-auth Session 并兼容旧 Bearer 接口](./0002-unified-auth-legacy-bearer.md) — 被 ADR-0006 替代。
- [ADR-0005：R2 公开资源与私有资源分 Bucket](./0005-separate-public-private-r2.md) — 被 ADR-0007 替代。

## 维护规则

- 已接受 ADR 不直接改写结论；架构变化通过新 ADR 替代旧 ADR。
- 新 ADR 使用四位递增编号和简短文件名。
- ADR 记录决定和原因，不复制 API、部署命令或完整实施步骤。
- 代码或文档改变 ADR 所定义的边界时，必须在同一改动中更新状态和引用。
