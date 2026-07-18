# ADR-0003：单机 FFmpeg Worker、PostgreSQL 轮询与 R2 媒体存储

状态：accepted

第一版媒体链路由腾讯云 CVM 上的单并发 FFmpeg Worker 轮询 PostgreSQL `media_jobs`，源文件和播放产物存入私有 Cloudflare R2。选择数据库任务而不是 Redis/BullMQ，选择单码率 HLS 而不是 DRM 或多码率，是为了适配 4C8G 单机和当前业务规模；任务必须具备租约、超时、最多三次重试和幂等输出路径。
