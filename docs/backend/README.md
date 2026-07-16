# 浮光AIGC后端文档

> 状态：`ACTIVE`。本目录是后端业务、接口、数据、媒体、安全和部署的唯一权威文档。

## 系统范围

系统包含三个业务端：

- 官网：品牌内容、公开课程与案例、商务咨询；不提供课程下单或在线支付。
- 学院：统一账号、课程授权、视频学习、进度、作业提交和反馈。
- 管理后台：内容、课程、学员、线下订单、媒体、留言、权限和审计。

通用 SaaS 底座继续提供 better-auth、RBAC、Drizzle、配置、邮件、R2、通用支付、订阅和积分能力。课程业务在现有底座上扩展，不建立第二套认证、权限或存储框架。

## 已冻结架构

- 单台腾讯云 CVM，4 核 CPU、8 GB 内存。
- PostgreSQL 自部署在同一台 CVM，仅 Docker 内网访问。
- API、Media Worker、PostgreSQL、ClamAV、Caddy 使用 Docker Compose 运行。
- Cloudflare R2 分为公开资源 Bucket 和私有资源 Bucket，合计容量预算约 100 GB。
- Media Worker 轮询 PostgreSQL `media_jobs`，第一版不使用 Redis/BullMQ。
- 单码率 HLS，不使用 DRM、多码率或应用服务器视频代理。
- 官网、学院、后台共用 better-auth Cookie Session。
- 旧管理后台通过 Bearer 兼容层访问同一套 Session 和用户数据。
- 课程不在官网在线支付；后台只管理线下订单、人工确认和课程授权。

## 文档导航

- [架构](./ARCHITECTURE.md)：边界、服务、认证和兼容策略。
- [API](./API.md)：接口约定与业务接口清单。
- [数据模型](./DATA_MODEL.md)：实体、索引、关系和状态机。
- [媒体](./MEDIA.md)：R2、FFmpeg Worker、HLS 和任务处理。
- [安全](./SECURITY.md)：富文本、上传、权限、限流和审计。
- [部署](./DEPLOYMENT.md)：4C8G CVM、Docker Compose、备份和恢复。
- [实施路线](./ROADMAP.md)：阶段、交付物和验收标准。
- [领域词表](./CONTEXT.md)：本项目统一术语。
- [架构决策](./adr/README.md)：已批准且难以逆转的技术和边界决策。

## 规格标记

- `CONFIRMED`：来自旧管理后台的实际请求，兼容路径、方法、字段和响应。
- `REQUIRED`：官网、学院或管理闭环必须实现的新能力。
- `DECIDED`：已经批准的架构或产品边界，不再作为待选方案。

## 研究来源

旧管理后台接口来自 2026-07-13 对 `https://mg.staraigc.cn/dashboard` 的只读研究，研究角色为 `admin`、`teacher`。研究过程中没有执行创建、保存、删除、收款、退款、禁用或授权操作。
