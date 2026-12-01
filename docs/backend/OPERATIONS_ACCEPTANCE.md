# 生产运维验收

> 仓库 GitHub Actions 已停用（2026-12-01 回读 `enabled=false`），下文 Workflow 门禁当前无法运行。保留这些发布验收要求；重新启用并实际通过前，不得声称 CI 或生产验收已通过。代码交付不等于批准生产发布，当前证据边界见 [交付基线](../specs/delivery-baseline-v1.md)。

运维验收与功能回归分开。`pnpm test:e2e` 继续负责本地页面质量；
`pnpm test:ops` 只对已部署环境做无写入的黑盒检查，不启动本地 Web
服务，不连接数据库，也不依赖教师或课程页面的 DOM 结构。

## 验收分层

| 层级           | 执行时机                  | 自动验收                                                                        | 不能替代的证据                    |
| -------------- | ------------------------- | ------------------------------------------------------------------------------- | --------------------------------- |
| PR 质量门禁    | 每个 PR                   | 单测、类型、构建、依赖审计、响应式/CLS                                          | 部署环境的 TLS、R2、ClamAV 和日志 |
| 部署黑盒门禁   | 预发/生产发布前           | TLS 证书、HSTS、安全头、`live/ready`、revision + 行为指纹、错误页脱敏、公开入口 | 数据库可恢复性和外部日志内容      |
| 真实依赖 smoke | GitHub Environment 审批后 | Cookie 身份、admin/teacher 对象权限、真实 R2 签名播放、附件授权                 | ClamAV 恶意样本拒绝及清理         |
| 发布演练       | 每月及重大迁移前          | 迁移副本、备份恢复、回滚决策                                                    | 实际 RPO/RTO 和负责人签字         |

## COS 生产验收清单

以下项目必须在预发或生产发布窗口逐项留存证据；本仓库只执行本地配置校验，不修改
生产服务器或腾讯云控制台：

- [ ] 使用受控 `.env.production` 执行 `pnpm ops:validate`，通过五个 `COS_*` 变量、
      完整 `R2_PRIVATE_*` 配置、`COS_BUCKET == R2_PRIVATE_BUCKET`、
      `COS_REGION == R2_PRIVATE_REGION` 和 `R2_PRIVATE_ENDPOINT` 地域校验。
- [ ] 确认 `COS_STS_ENDPOINT` 没有隐式默认值；缺失或地域不匹配时，`/health/ready`、
      Worker 启动和视频 authorize 都 fail closed，返回或记录稳定的
      `COS_STS_UNAVAILABLE`，且不产生会话/资产。
- [ ] 检查 Compose 渲染结果：`app` 和 `media-worker` 获得 COS/provider 与私有业务
      存储声明，任何服务环境不注入 `R2_BACKUP_*`。
- [ ] 在 CAM 中核对服务端 `sts:GetFederationToken`，并验证返回策略只允许一个 Bucket、
      一个服务端 Object Key 和规定的 Multipart actions；不得有通配符或备份 Bucket。
- [ ] 在 COS 中核对精确 `Allow-Origin`、Multipart 所需方法/请求头和 `ETag`/
      `x-cos-request-id` 暴露头；禁止 `*`，实际来源完成浏览器预检和小文件上传。
- [ ] 用专用测试账号完成 authorize、分片上传、confirm、Worker 安全处理及播放/下载；
      应用和边缘日志不得出现长期/临时密钥、COS token、Cookie 或签名 URL。

发布失败时只切回上一组 app/worker/tools 不可变镜像 digest；不删除新增数据库结构、
直传会话或已存在 COS 对象。回滚后重新检查 `/health/ready`、Worker 心跳和旧版本兼容性，
未完成会话交给过期清理；schema 不兼容时按 `DEPLOYMENT.md` 的备份恢复边界处理。

## Playwright Ops

本地对预发环境执行：

```bash
OPS_BASE_URL=https://staging.example.com \
OPS_EXPECTED_REVISION=<exact-git-sha-or-image-tag-or-oci-digest> \
pnpm test:ops
```

只有本地 Compose 演练允许 HTTP：

```bash
pnpm ops:local:smoke
```

该命令使用 `deploy/compose.env.example` 中固定的 Docker context、Compose project、
应用镜像名和命名卷，构建和启动 4C8G 资源预算下的完整本地拓扑；它不会读取当前
worktree 名称或宿主机数据库变量，再以 `OPS_BASE_URL=http://127.0.0.1:8080` 和
`OPS_ALLOW_HTTP=true` 执行黑盒检查。

HTTP 开关不得配置到 `staging` 或 `production` GitHub Environment。

`.github/workflows/production-readiness.yml` 只能手动触发，并绑定 GitHub
Environment 的审批规则。每个环境必须配置：

- Variable `OPS_BASE_URL`。
- Workflow input `target_revision`，必须等于本次部署镜像构建时的 `git rev-parse HEAD`
  （CI 注入值 `${{ github.sha }}`，二者同源），且与被测部署只读 `GET /health/version`
  返回的 `revision` 完全一致；缺失或不一致时 `pnpm test:ops` 失败。部署运行环境暴露
  给应用的 `BUILD_REVISION` 必须与镜像构建时注入的同一 git HEAD 值一致，禁止手工或
  过期传参——陈旧值会把 revision 与部署代码解绑，`deployment-blackbox` 会直接拦截。
- Secrets `INTEGRATION_ADMIN_EMAIL`、`INTEGRATION_ADMIN_PASSWORD`、
  `INTEGRATION_LEARNER_EMAIL`、`INTEGRATION_LEARNER_PASSWORD`、
  `INTEGRATION_TEACHER_A_EMAIL`、`INTEGRATION_TEACHER_A_PASSWORD`、
  `INTEGRATION_TEACHER_B_EMAIL`、`INTEGRATION_TEACHER_B_PASSWORD`。
- Variables `INTEGRATION_VIDEO_ASSET_ID`、
  `INTEGRATION_SUBMISSION_ATTACHMENT_ID`；对应对象必须是专用、可重复读取的
  smoke fixture。
- Variables `INTEGRATION_TEACHER_A_COURSE_ID`、`INTEGRATION_TEACHER_B_COURSE_ID`、
  `INTEGRATION_TEACHER_A_SUBMISSION_ID`、`INTEGRATION_TEACHER_B_SUBMISSION_ID`、
  `INTEGRATION_TEACHER_A_MEDIA_ASSET_ID`、`INTEGRATION_TEACHER_B_MEDIA_ASSET_ID`；
  两名教师各自只绑定对应课程，提交和私有媒体必须分别属于对应课程。
- 如要验收公开案例播放，再配置 `INTEGRATION_PORTFOLIO_CASE_ID`。

## 生产 = 哪个 commit 的证据（revision + 行为指纹双确认）

`/health/version` 的 `revision` 只是第一个证据，不能单独证明部署的就是声称的 commit
（2026-08-09 生产实测：revision 报告 `f869d89`，实际代码行为已是 `b74606a` 之后）。
每次预发/生产发布必须同时留存以下两类证据，二者必须指向同一 commit：

1. **revision 证据**：`GET /health/version` 返回的 `revision` 必须等于本次部署镜像
   构建时 `git rev-parse HEAD`（CI 注入 `${{ github.sha }}`，镜像 tag
   `sha-<40 位 hex>` 来自同一 commit），并等于 `production-readiness.yml`
   `deployment-blackbox` 的 `OPS_EXPECTED_REVISION`（输入 `target_revision`）；
   不一致即 pipeline 失败。
2. **行为指纹证据**：至少复核一个该 commit 独有的、可机器验证的可观测行为；声称的
   commit 早于当前基线时，应改用该 commit 独有的指纹（如某路由存在、sitemap 含某条目）。
   当前代码基线（`b74606a` 移除 SaaS 路由之后）的指纹示例：
   - `/pricing` 返回 `404`；
   - `/sitemap.xml` 内容不含 `/pricing`，且静态路径与声称 commit 的 `STATIC_PATHS`
     一致。

生产部署后必须立即执行 `production-readiness.yml` 的 `deployment-blackbox`
（`OPS_EXPECTED_REVISION` 必须等于实际 `GET /health/version` 返回值）。生产当前仍走
手动部署，本门禁是发布 checklist 强制项，不得以人工核对替代；两类证据冲突时发布状态
为不通过，必须回滚到上一组不可变镜像 digest 后重新验收。

## 仍然阻断发布的项目

Playwright 通过不代表下列项目已通过：

1. **教师对象权限**：production-readiness 的 Cookie Session smoke 已接入两个教师、
   两门隔离课程、两组提交和两组私有媒体 fixture。它双向验证教师只能读取绑定课程，
   `course_teacher` 绑定之外的课程和对象读取被拒绝，读取他人提交返回 `403`，读取无权私有媒体沿用现有 `404` 语义。该门禁通过只证明
   远端 fixture 和 API 黑盒结果，不替代外部部署配置审查。
2. **ClamAV 真实 smoke**：需要一个专用上传 fixture，分别提交无害文件和
   EICAR 样本，验证无害文件进入 `ready`、EICAR 被拒绝、R2 无残留对象、
   临时文件被清理。当前仓库没有生产清理 scheduler；该 smoke 只在隔离联调环境运行，
   不能替代 pending sweep、删除重试和告警调度的生产验收。
3. **Playback 外部日志**：需要日志平台的只读查询通道。使用一枚专用 canary
   token 请求 manifest 后，必须在 Caddy、宿主机、CDN/WAF 和错误上报中证明原 token
   为零命中，且只出现 `[REDACTED]`。
4. **迁移副本演练**：必须在脱敏的生产副本上执行 `pnpm db:migrate`，不能用
   空库迁移代替。
5. **恢复演练**：必须从真实备份 Bucket 取得最新 dump，在临时 PostgreSQL
   执行 `ALLOW_RESTORE_CHECK=true pnpm backup:restore-check`，记录 SHA-256、关键表行数和实际 RTO。
   上述任一项缺少证据时，发布状态仍为不通过。

## 已在本地闭环的部署基线

- `compose.prodlike.yml` 已提供 Caddy、Web、独立 Media Worker、PostgreSQL、
  ClamAV 和一次性 migration 服务，并按 4 核 8 GB 设置资源上限。
- Dockerfile 已提供相互独立的 Web、Worker 和 Tools target；Web/Worker 镜像均包含
  FFmpeg/FFprobe，Worker 不再伪装为 Web 进程。
- Caddy 是唯一发布宿主机端口的服务；本地默认只绑定 loopback，生产只应开放
  TCP 80/443。Playback manifest 路径不写入 Caddy access log。
- `pnpm ops:local:smoke` 会执行真实容器构建、空库 migration、服务健康检查和
  Playwright Ops。该结果证明部署基线可运行，但不替代上述真实外部依赖与生产数据证据。
