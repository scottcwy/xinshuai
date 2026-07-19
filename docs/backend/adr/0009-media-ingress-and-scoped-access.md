# ADR-0009：服务端媒体入口与 scoped 访问授权

状态：accepted

V1 的管理媒体和学员附件都通过 API `multipart/form-data` 流式落盘，执行真实 MIME、ClamAV 和视频 FFprobe 校验后再写 R2；客户端不能指定 Bucket 或对象 Key。管理图片进入公开 Bucket，视频和附件进入私有业务 Bucket。上传强制 24 小时幂等键，并以 PostgreSQL 租约限制全局并发。

附件在不可变 submission 创建前先成为用户拥有的 pending asset，Key 不包含 submission ID；submission 事务只绑定数据库关系，不移动 R2 对象。未绑定附件 24 小时清理。

课程播放和管理预览使用 Cookie Session 加短时 scoped token，公开案例使用只绑定 active case 的匿名短时 token；所有 manifest 将分片改写为 R2 短时签名 URL。资格撤销立即阻断新授权，已签发分片最多保留 15 分钟。私有附件下载只能从 submission attachment 授权，禁止裸媒体通用下载接口。
