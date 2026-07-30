# ADR-0010：结构化公开内容与持久化容量快照

状态：accepted

`site-config/home-content` 继续使用草稿、发布版本和回滚，但只接受 API.md 的固定中文 Schema；内容编辑不能提交组件、CSS、HTML 模板或认证基础设施配置。案例、团队、品牌和社交账号使用独立结构化表和 `isActive` 即时公开，不加入第二套版本系统。团队作品引用案例，不直接公开裸媒体资产。

管理写入只保存公开图片资产 ID，公开 API 由服务端校验资产并内联 `{ id, url }`，不提供通用公开媒体枚举接口。公开视频仍保存在私有业务 Bucket，通过案例 scoped token 播放。

对象存储容量由一次性 `storage:capacity` 命令分页列举三个 Bucket 和业务前缀，成功结果追加到 PostgreSQL snapshot；生产环境由外部 scheduler 每 30 分钟调用。快照仅供内部运维使用，不通过 HTTP API 或 Dashboard 暴露，也不作为媒体上传前置条件。采集失败保留旧数据并告警，禁止用零值覆盖。
