# Dashboard 后端阻塞清单

> 该清单只记录前端已按冻结契约预留的适配点，不是新的 API 契约。接口路径、字段、错误码以 `docs/backend/API.md` 为准。

## 当前阻塞

| 页面/能力                      | 前端适配点                                                                 | 缺少的后端事实                                                                                            | 当前 UI 行为                                                                 |
| ------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Dashboard 入口权限             | `/api/admin/me/permissions`                                                | 当前用户实际 `permissions: string[]`、admin/teacher 角色与课程对象范围                                    | 不渲染后台壳；显示契约阻塞，不把普通 User 当空数据                           |
| 用户与角色字段                 | `/api/admin/users*`、`/api/admin/users/:userId/roles`、`/api/admin/roles*` | 用户 `status/roles/tags`、角色既有 `permissionIds`、权限列表 `id` 及高风险写请求的 `currentPassword` 字段 | 用户列表可读状态；角色绑定和角色权限保存仅在字段完整时启用，失败保留当前界面 |
| 概览                           | `/api/admin/dashboard/overview`                                            | 待批改、留言、媒体任务、告警、课程、学员、订单、三 Bucket 容量摘要字段                                    | 显示局部指标卡和契约字段，不填充旧用户/角色统计                              |
| `site-config` / `home-content` | `/api/admin/site-content/:key` 全套操作                                    | 固定 Schema、版本字段、发布/回滚返回值和 `VERSION_CONFLICT` data                                          | 真实查询入口 + 草稿/预览/发布/版本/回滚状态壳                                |
| 案例/团队/品牌/社交账号        | `/api/admin/{resource}`                                                    | 具体 resource 名称、分页字段和结构化 Schema                                                               | 显示资源字段与错误码阻塞，不猜路径                                           |
| 商务留言                       | `/api/admin/inquiries`                                                     | 分页筛选白名单、`is_read` 写入字段和软删除冲突语义                                                        | 真实 Query 入口，暂不写临时表单                                              |
| 课程运营                       | `/api/admin/courses*`、chapters、lessons、assignments、teachers            | 详情嵌套结构、发布校验结果、teacher 对象权限返回格式                                                      | 真实列表入口和发布校验契约壳                                                 |
| 提交/进度                      | `/api/admin/assignments/:assignmentId/submissions`、reviews                | 课程筛选/状态筛选及进度列表 endpoint 尚未完整定义                                                         | 需要对象 ID 的页面显示字段与错误码阻塞                                       |
| 课程资格                       | `/api/admin/courses/:courseId/access-grants`                               | 课程选择器、来源流水返回和 revoke data                                                                    | 显示资格事实字段，不显示“总天数”替代流水                                     |
| 线下课程订单                   | `/api/admin/course-orders*`                                                | 创建/确认/退款响应中的资格记录、密码验证错误 data                                                         | 仅使用课程订单契约，不调用通用 `/api/admin/orders`                           |
| 媒体/容量/运维                 | media-assets、media-jobs、alerts、audit-logs、exports                      | 三 Bucket 容量 endpoint、任务列表 endpoint、CSV Content-Disposition/审计返回                              | 资产/告警/审计真实路径适配，其他显示阻塞                                     |
| 服务配置                       | 后端 API 文档未列出 Dashboard 配置 endpoint                                | 固定配置 Schema、脱敏规则、写审计字段                                                                     | 不再从前端导入 `src/modules/*`，显示契约阻塞                                 |

## 联调规则

- 不添加永久 mock、fixture 或第二套请求层。
- API 可用后删除对应契约阻塞分支，接入真实字段和 TanStack Query invalidate。
- 后端返回 `401/403/409` 时，前端分别显示重新登录、无权访问和冲突重载；403 不转为空状态。
- 高风险写操作在 API 明确密码字段和错误码前，不实现“看起来可用”的确认/退款/回滚按钮。
