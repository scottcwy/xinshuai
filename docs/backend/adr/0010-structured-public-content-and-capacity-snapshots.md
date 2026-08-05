# ADR-0010：结构化公开内容与持久化容量快照

状态：accepted

`site-config/home-content` 继续使用草稿、发布版本和回滚，但只接受 API.md 的固定中文 Schema；内容编辑不能提交组件、CSS、HTML 模板或认证基础设施配置。案例、团队、品牌和社交账号使用独立结构化表和 `isActive` 即时公开，不加入第二套版本系统。团队作品引用案例，不直接公开裸媒体资产。

管理写入只保存公开图片资产 ID，公开 API 由服务端校验资产并内联 `{ id, url }`，不提供通用公开媒体枚举接口。公开视频仍保存在私有业务 Bucket，通过案例 scoped token 播放。

对象存储容量由一次性 `storage:capacity` 命令分页列举三个 Bucket 和业务前缀，成功结果追加到 PostgreSQL snapshot；生产环境由外部 scheduler 每 30 分钟调用。快照仅供内部运维使用，不通过 HTTP API 或 Dashboard 暴露，也不作为媒体上传前置条件。采集失败保留旧数据并告警，禁止用零值覆盖。

## 修订（2026-08-03）：容量快照增加管理员只读监控展示

依据 `docs/specs/admin-system-status-monitoring-v1.md`，容量快照不再绝对禁止进入 Dashboard/HTTP API：新增管理员专用系统状态监控接口 `GET /api/admin/operations/status`，在 `capacity` 分区只读返回最近一条 `storage_capacity_snapshot`（分桶字节、总量、占比、采集时间与过期判定）。该接口要求真实 `admin` 系统角色与 `operations.read` 权限码，教师、学员和公开访问仍不可见；快照仍不作为媒体上传前置条件，采集失败仍保留旧值并告警。ADR-0010 其余语义不变。
