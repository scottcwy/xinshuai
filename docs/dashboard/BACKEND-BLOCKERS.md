# Dashboard 后端阻塞清单

> 状态：`ACTIVE`。本文只记录当前仍影响 Dashboard/学员联调或发布的动态阻塞，不重复 API、数据模型、稳定工作流和已完成切片。接口路径、字段、错误码以 [`后端 API 规格`](../backend/API.md) 为唯一权威。

## 发布与联调阻塞

| 能力                     | 当前事实                                                                                                                                                                               | 解除条件                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Playback 日志脱敏        | 应用内已把 manifest token 替换为 `[REDACTED]`；Caddy、宿主机、云平台和 CDN 的 access/error log 仍没有仓库内证据。                                                                      | 使用专用 canary token 请求 manifest，检查所有外部日志面，证明原始 token、Cookie、query 和签名分片 URL 均未落日志。            |
| 小节作业 M:N 管理        | `GET/PUT /api/admin/lessons/:lessonId/assignments` 已存在，但课程详情仍保留 legacy `lesson.assignmentId` 的读写路径；管理端尚未把 `assignmentIds[]` 作为唯一编辑来源。                 | 课程详情改为读取和整体替换 `assignmentIds[]`；legacy 字段只用于迁移兼容；发布快照、管理页面和学员小节详情通过多作业回归测试。 |
| 小节作业排序             | M:N `PUT` 接口接受有序 `assignmentIds[]`，但课程详情/小节编辑 UI 没有基于该集合的上移、下移或整体排序控件，教师无法稳定维护绑定顺序。                                                  | 管理端使用同一 `assignmentIds[]` 真源提供排序操作，并验证发布快照与学员端顺序。                                               |
| 作业发布与课程快照       | `publishAssignment` 只更新作业的 `publishedVersionId` 和 legacy 镜像字段，不推进所属课程 `draftVersion`，也不生成新的 `course_version`；已发布课程的学员仍可能读取旧快照中的作业版本。 | 明确“作业发布是否必须触发课程再发布”的产品语义，并让 draft version、快照和学员读取保持一致；补发布后回归测试。                |
| 发布快照归属校验         | M:N 写入路径检查同课程，但发布快照加载没有显式断言 `assignment.courseId` 与 lesson 所属课程一致，仓库缺少跨课程污染时的 fail-closed 发布测试。                                         | 发布前和快照加载时都显式拒绝跨课程绑定，并补跨课程绑定、不可枚举和事务回滚测试。                                              |
| 学员课程作业列表         | `GET /api/me/courses/:courseId/assignments` 按发布快照的小节绑定展开；同一作业绑定多个小节时会重复返回，当前没有去重或明确的课程级聚合语义。                                           | 冻结课程级列表的去重/分组响应契约，并让实现与学员页面、提交入口和历史资格读取一致。                                           |
| 官网学院边界             | `FRONTEND.md` 的原始规格要求课程详情外链到 `academy.staraigc.cn`，当前代码却提供站内 `/academy/:courseId` 并读取公开课程详情；课程封面也仍以 placeholder 展示。                        | 产品确认站内详情或外部学院其中一个边界，并同步 `FRONTEND.md`、路由、公开 API 消费和测试；未决前不得宣称学院闭环完成。         |
| 真实 Cookie/外部依赖联调 | 静态契约、类型和构建检查不能证明真实 admin/teacher 对象权限、Cookie Session、R2、ClamAV、FFmpeg、Turnstile 和邮件投递。                                                                | 在隔离联调环境运行 seed、默认 Smoke、媒体 Smoke，并补两个教师/两门隔离课程的负向对象权限证据。                                |

## 明确不提供的入口

`/api/admin/users/:userId/email-reset` 在 API 契约中明确不提供。Dashboard 不渲染邮箱重置入口；用户本人邮箱变更必须走当前密码和新邮箱验证，忘记密码走 better-auth password reset。

课程复制、批量操作和服务端持久化个人表格视图没有冻结契约，暂不在前端猜测实现。

## 验收记录

静态门禁每轮以新鲜命令输出为准：

```sh
rtk pnpm typecheck
rtk pnpm test:backend
rtk pnpm test
rtk pnpm build
rtk git diff --check
```

未提供真实账号、外部依赖或生产日志证据时，不能把本地测试结果写成成功会话、对象权限、媒体链路或部署验收已通过。
