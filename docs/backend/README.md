# 浮光AIGC后端文档

> 状态：`ACTIVE`。本目录是 API、业务规则、数据、Worker、安全、部署和运维的唯一权威文档。

## 边界

后端只包含：

- TanStack Start API 路由与业务服务。
- PostgreSQL 数据模型、事务和迁移。
- better-auth、RBAC、邮件、R2 和审计等基础能力。
- Media Worker、FFmpeg/FFprobe 和 ClamAV。
- Docker Compose、Caddy、备份、恢复、告警和 CI/CD 发布契约。

`/admin` 是内部前端，不属于后端。它与后端同仓、同应用、同部署，但职责和文档独立，见 [Dashboard 文档](../dashboard/README.md)。

## 业务范围

- 官网内容与商务留言。
- 课程、学习进度、作业提交和教师批改。
- 受限课程的课程访问资格。
- 课程媒体、转码和私有播放。
- 线下课程订单、审计和运维。

通用 SaaS 支付、订阅、积分和邀请码不属于本产品范围；对应产品路由已退役，历史数据结构和仍被共享基础测试引用的底层实现不构成业务入口。

## 已冻结决策

- `/admin` 是唯一管理后台；`mg.staraigc.cn` 完全废弃，不提供 Bearer、旧路径或旧响应兼容。
- 管理 API 使用 `/api/admin/*`，用户本人 API 使用 `/api/me/*`，公开 API 使用 `/api/public/*`，认证仅使用 better-auth `/api/auth/*`。
- 已注册且验证邮箱的人统一为 **User**；内置角色只有 `admin` 和 `teacher`。
- 免费课程向所有已验证 User 开放；受限课程必须具有有效课程访问资格。
- 单台 4C8G 腾讯云 CVM，PostgreSQL 自部署，Media Worker 通过 PostgreSQL 租约队列单并发处理。
- R2 分为公开资源、私有业务资源和备份三个隔离 Bucket，合计预算 100 GB，备份保留 20 GB。
- 系统整体替换上线，不与旧后台并行；CI/CD 质量门禁通过后仍需人工批准生产发布。

## 文档导航

- [架构](./ARCHITECTURE.md)：应用边界、认证、权限和业务域。
- [API](./API.md)：路由、响应和错误契约的唯一权威。
- [数据模型](./DATA_MODEL.md)：实体、索引、关系和状态机。
- [媒体](./MEDIA.md)：R2、Worker、HLS 和播放授权。
- [安全](./SECURITY.md)：认证、上传、高风险操作、限流和审计。
- [部署](./DEPLOYMENT.md)：单机资源、备份恢复、CI/CD 和回滚。
- [生产运维验收](./OPERATIONS_ACCEPTANCE.md)：部署黑盒、真实依赖 smoke 和恢复证据。
- [联调准备](./INTEGRATION.md)：本地账号、可重复 fixture、Smoke Test 和交接边界。
- [实施路线](./ROADMAP.md)：整体重构交付顺序和阻断式验收。
- [领域词表](./CONTEXT.md)：统一业务语言。
- [架构决策](./adr/README.md)：难以逆转的决策及替代关系。

## 状态标记

每项能力同时使用两个维度：

- 需求：`REQUIRED` 表示必须实现；`DECIDED` 表示边界已冻结。
- 实现：`PLANNED` 表示尚未实现；`IMPLEMENTED` 表示代码已存在；`VERIFIED` 表示已通过对应验收。

旧后台只作为 `REFERENCE` 需求研究来源，不构成任何兼容承诺。本轮新增业务能力默认为 `REQUIRED / PLANNED`，直到代码与验收证据同步更新。
