# PostgreSQL 数据模型

> 状态：身份/RBAC 核心 Schema 已为 `REQUIRED / VERIFIED`；当前用户资料、有效权限读取和完整用户管理补齐契约已为 `REQUIRED / IMPLEMENTED`，邮箱变更仍为 `REQUIRED / PLANNED`；`course_teacher`、章节/小节/作业结构、`media_asset/media_job` 基础模型、站点内容版本生命周期、提交/附件/批改、restricted 提交所需的资格只读校验、学习目录与进度、人工 `course_access_grant` 流水、课程订单和订单驱动资格生命周期已为 `REQUIRED / VERIFIED`；阶段 6 的审计查询、告警读取/解决和当前筛选 CSV 已为 `REQUIRED / VERIFIED`；媒体 Worker/HLS、站点内容字段级 Schema 和上传/播放 API 仍为 `REQUIRED / PLANNED`。生产 Schema 以 `schema.postgres.ts` 为准。

## Schema 原则

- 生产权威模板为 `src/config/db/schema.postgres.ts`。
- 金额使用整数分，时间使用带时区时间戳并在 API 中输出 UTC。
- 业务主键保持项目现有字符串 ID 约定。
- 订单、资格、进度、提交、批改和审计不级联删除。
- 内容和媒体使用 `deleted_at` 软删除。
- 状态字段是受控字符串，转移由服务层条件更新校验。
- JSON 只存储结构化、有版本 Schema 的内容；有独立生命周期、权限或引用的对象必须建表。

## 身份与 RBAC

| 表                | 关键字段                                             |
| ----------------- | ---------------------------------------------------- |
| `user`            | 复用 better-auth；`email, email_verified, is_active` |
| `role`            | 复用现有 RBAC；增加 `is_system` 保护 `admin/teacher` |
| `permission`      | 由代码/迁移注册的不可编辑权限码                      |
| `role_permission` | 角色与已注册权限的关系                               |
| `user_role`       | 用户与管理角色的关系                                 |
| `user_tag`        | 可选运营标签，不参与鉴权                             |
| `verification`    | 复用 better-auth；保存一小时有效的邮箱变更 pending   |

约束：

- `user.email` 唯一；只有验证后邮箱才能学习。
- `role.name` 唯一；`admin/teacher` 的 `is_system=true`，不得删除或修改内部名称，其权限映射由代码初始化同步且 API 不可修改。
- `permission.code` 唯一，Dashboard 无写入权限码的能力。
- `role_permission(role_id, permission_id)` 和 `user_role(user_id, role_id)` 唯一。
- 移除角色后撤销受影响用户的活动 Session；始终保留至少一名有效管理员。
- 有效角色要求 `role.status=active` 且 `user_role.expires_at` 为空或晚于当前时间；只有存在有效 `admin/teacher` 管理角色时才汇总有效权限，否则当前用户权限投影返回空集合。通过门禁后只汇总未软删除且仍存在于代码注册表的权限码。
- 邮箱变更 pending 复用 `verification`，TTL 固定为 1 小时，同一用户新请求原子替换旧请求。成功验证一次性消费记录；已占用邮箱或邮件发送失败不保留可消费 pending。
- 邮箱变更尝试次数通过 PostgreSQL 审计/verification 时间记录判断，不新增 Redis 限流状态。

## 课程与教学

| 表                      | 关键字段                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `course`                | `title, category, excerpt, content_html, cover_asset_id, access_policy, access_days, is_published, sort_order, deleted_at` |
| `course_teacher`        | `course_id, teacher_user_id, assigned_by, created_at`                                                                      |
| `chapter`               | `course_id, title, sort_order, deleted_at`                                                                                 |
| `lesson`                | `chapter_id, title, description, video_asset_id, assignment_id, is_required, sort_order, deleted_at`                       |
| `assignment`            | `name, content_html, content_text, deleted_at`                                                                             |
| `submission`            | `assignment_id, user_id, attempt_no, content_html, submitted_at`                                                           |
| `submission_attachment` | `submission_id, asset_id, original_name, size_bytes, created_at`                                                           |
| `submission_review`     | `submission_id, reviewer_id, grade(0..100), feedback, created_at, invalidated_at`                                          |
| `lesson_progress`       | `user_id, lesson_id, completed, completed_at, last_activity_at`                                                            |
| `video_progress`        | `user_id, lesson_id, position_seconds, duration_seconds, updated_at`                                                       |

约束：

- `course.access_policy` 只允许 `free/restricted`。
- `course_teacher(course_id, teacher_user_id)` 唯一；教师用户必须当前拥有 `teacher` 角色。
- `chapter(course_id, sort_order, id)` 和 `lesson(chapter_id, sort_order, id)` 支持稳定排序。
- `submission(assignment_id, user_id, attempt_no)` 唯一；每次提交都是新记录。
- `submission_review(submission_id, created_at, id)` 保留每次批改；当前批改是最新未失效记录。
- `submission`、`submission_attachment` 和 `submission_review` 不级联删除；历史事实只能追加或由失效时间标记排除。
- `lesson_progress(user_id, lesson_id)` 和 `video_progress(user_id, lesson_id)` 唯一；资格过期不删除进度。
- `lesson_progress` 的 `completed` 默认 `false`；`completed_at` 只在首次完成时写入，普通进度上报不得清空。
- `video_progress.position_seconds` 为非负整数；`duration_seconds` 从关联 `media_asset.duration_seconds` 读取，可为空；已知时位置不得超过时长。
- 进度表的外键不级联删除，历史进度不得因课程、小节或用户记录删除而被应用层级联清除。
- 免费课程可记录进度，V1 不允许创建人工批改。

## 学习进度实体

`lesson_progress` 和 `video_progress` 都使用 `(user_id, lesson_id)` 作为复合唯一键，不额外暴露自增或随机实体 ID。

`lesson_progress`：

- `user_id`、`lesson_id`：必填外键。
- `completed`：非空 boolean，默认 `false`。
- `completed_at`：可空 UTC 时间戳。
- `last_activity_at`：非空 UTC 时间戳，每次成功进度写入更新。

`video_progress`：

- `user_id`、`lesson_id`：必填外键；只为关联视频的小节建立记录。
- `position_seconds`：非负整数，默认 `0`。
- `duration_seconds`：可空非负整数，由关联媒体资产读取，不接受客户端覆盖。
- `updated_at`：非空 UTC 时间戳，每次成功进度写入更新。

进度写入必须在一个事务中完成课程/小节归属校验、资格校验、完成状态单向更新、视频位置更新和时间戳更新。资格失效不删除历史进度；受限课程失效后只允许本人读取已有进度。

## 课程访问资格

`course_access_grant` 是权威历史，每次赠送、订单购买或补偿延期各一条：

阶段 4 先实现该表作为 restricted 提交和学习接口的只读依赖；阶段 5 已实现人工赠送、历史读取、撤销、课程订单驱动资格创建和退款撤销。所有来源都写入独立历史记录。

| 字段                                    | 语义                          |
| --------------------------------------- | ----------------------------- |
| `course_id, user_id`                    | 对应受限课程和用户            |
| `source_type`                           | `manual/order/compensation`   |
| `source_id`                             | 订单等来源 ID；手工记录可为空 |
| `starts_at, expires_at`                 | 本条资格对应的生效区间        |
| `granted_by, reason`                    | 操作人和原因                  |
| `revoked_at, revoked_by, revoke_reason` | 可选撤销信息                  |
| `created_at`                            | 创建时间                      |

约束与计算：

- 订单来源使用 `(source_type, source_id)` 唯一索引；`source_id` 为 `NULL` 的手工记录允许并存，非空来源不得重复。
- 有效资格要求 `revoked_at IS NULL AND starts_at <= now < expires_at`。
- 新增 N 天时，起点为 `max(now, 用户该课程未撤销资格的最晚 expires_at)`，终点为起点加 N 天。
- 退款只撤销对应订单的资格记录。已产生的后续资格时间区间不回写、不压缩；这是为了保持历史事实不可变。
- 人工赠送使用 `source_type=manual`、`source_id=NULL`，每次操作新增一条记录；不能覆盖已有资格。
- 人工撤销只写入 `revoked_at, revoked_by, revoke_reason`，重复撤销返回状态冲突，不删除历史进度或其他资格。

## 线下课程订单

| 表             | 关键字段                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `course_order` | `user_id, course_id, amount_cents, status, payment_method, external_trade_no, access_days, created_by, confirmed_by, paid_at, cancelled_at, refunded_by, refunded_at` |

`course_order` 与通用 SaaS `order` 表完全独立。一张课程订单只有一个用户和一门课程，V1 没有 `order_items` 和部分退款。

```text
pending --confirm--> paid --refund--> refunded
pending --cancel---> cancelled
```

- `course_order(status, created_at, id)` 用于稳定列表。
- 非空 `external_trade_no` 唯一。
- 确认和退款必须用状态条件更新，重复请求不产生重复副作用。

## 系统告警

`system_alert` 保存由备份、Worker、媒体失败和容量检查产生的可处理告警。Dashboard 只能读取和解决，不能创建、修改消息或删除历史。

| 字段                       | 语义                                                               |
| -------------------------- | ------------------------------------------------------------------ |
| `type`                     | `backup_failure/worker_heartbeat/media_failure/capacity_threshold` |
| `severity`                 | `info/warning/critical`                                            |
| `status`                   | `open/resolved`                                                    |
| `message`                  | 脱敏后的管理员可见消息，服务端最多 2000 字符                       |
| `detected_at`              | 告警发现时间                                                       |
| `resolved_by, resolved_at` | 解决操作人和时间，可为空                                           |

`system_alert(status, detected_at)` 和 `system_alert(type, detected_at)` 支持当前告警列表；解决使用行锁和条件状态更新，并在同一事务内写 `alert.resolve` 审计。

## 站点内容

| 表                      | 关键字段                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `site_content_document` | `key, draft_json, schema_version, version, updated_by, updated_at`                  |
| `site_content_version`  | `document_id, version, content_json, published_by, published_at, source_version_id` |
| `portfolio_case`        | 结构化案例字段、`video_asset_id, sort_index, deleted_at`                            |
| `team_member`           | 团队字段、`sort_order, is_active, deleted_at`                                       |
| `team_member_portfolio` | `team_member_id, media_asset_id, sort_order`                                        |
| `brand`                 | `name, logo_asset_id, sort_order, is_active, deleted_at`                            |
| `social_account`        | `name, logo_asset_id, link, sort_order, is_active, deleted_at`                      |
| `inquiry`               | 联系人字段、`dedupe_key, is_read, read_at, deleted_at`                              |

- V1 仅中文，模型不包含 `locale`。
- `site_content_document.key` 唯一且只允许 `site-config/home-content`。
- 公开内容通过文档指向的当前发布版本读取；回滚生成新发布版本，不删除历史。
- 当前实现只校验结构化 JSON 对象；字段级固定 Schema 待冻结文档补充后再加入服务层。

## 媒体、附件与审计

| 表             | 关键字段                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `media_asset`  | `kind, bucket_class, title, source_key, manifest_key, status, error_code, error_message, duration_seconds, size_bytes, deleted_at` |
| `media_job`    | `asset_id, kind, status, attempts, lease_owner, lease_expires_at, error_code, error_message, started_at, finished_at`              |
| `audit_log`    | `actor_id, action, resource_type, resource_id, before_json, after_json, ip, user_agent, created_at`                                |
| `system_alert` | `type, severity, status, message, detected_at, resolved_by, resolved_at`                                                           |

- `media_job(status, lease_expires_at, created_at, id)` 支持任务领取。
- `media_asset.source_key` 必须与 `bucket_class` 的三类命名空间匹配；不接受路径穿越片段或相似前缀。
- `media_job.attempts` 取值为 `0..3`；自动重试只允许在未达到 `3` 次时进行，`running` 必须持有未过期租约。
- `audit_log(resource_type, resource_id, created_at)` 和 `audit_log(actor_id, created_at)` 支持追溯。
- 审计日志至少保留两年，应用 API 不提供修改或删除。

容量阈值是 service 层策略，不新增数据库快照表：采集器提供三个 Bucket 的字节数，`evaluateBucketCapacity` 计算总预算、80% 告警和 90% 视频上传阻断；数据库备份在容量阻断状态下仍允许执行。容量快照持久化和读取 API 尚未冻结。

## 必须的事务边界

- 课程订单确认、课程资格创建和审计。
- 整单退款登记、对应资格撤销和审计。
- 角色与角色权限变更、必要 Session 撤销和审计。
- 最后一名有效管理员校验与角色/用户状态更新：按稳定顺序锁定有效 admin 映射及对应用户后重新计算。
- 用户状态真实变更、目标用户 Session 撤销和审计。
- 邮箱变更 pending 替换；验证成功时 pending 消费、邮箱切换、全部 Session 撤销和审计。
- 媒体任务领取和租约写入。
- 站点内容发布/回滚、版本更新和审计。

R2 操作不能加入数据库事务。使用确定性对象 Key、可重试写入和数据库状态补偿。
