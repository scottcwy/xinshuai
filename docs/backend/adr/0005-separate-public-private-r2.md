# ADR-0005：R2 公开资源与私有资源分 Bucket

状态：superseded by ADR-0007

Cloudflare R2 使用两个 Bucket：公开 Bucket 保存官网案例封面、团队头像、品牌 Logo 和首页图片，并绑定稳定公开域名；私有 Bucket 保存课程视频、HLS、作业附件和数据库备份，只通过短时签名地址访问。两个 Bucket 合计容量预算约 100 GB。分离是为了同时满足官网缓存和 SEO 需要，以及学院资源的访问控制，禁止在同一个公开 Bucket 中混存私有内容。
