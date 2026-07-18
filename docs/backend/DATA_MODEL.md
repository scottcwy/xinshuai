# PostgreSQL 数据模型

> 状态：新业务实体为 `REQUIRED / PLANNED`。当前 `schema.postgres.ts` 仍主要是通用 SaaS Schema，不得把本文档误认为已实现现状。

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

约束：

- `user.email` 唯一；只有验证后邮箱才能学习。
- `role.name` 唯一；`admin/teacher` 的 `is_system=true`，不得删除或修改内部名称。
- `permission.code` 唯一，Dashboard 无写入权限码的能力。
- `role_permission(role_id, permission_id)` 和 `user_role(user_id, role_id)` 唯一。
- 移除角色后撤销受影响用户的活动 Session；始终保留至少一名有效管理员。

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
| `submission_review`     | `submission_id, reviewer_id, grade, feedback, created_at, invalidated_at`                                                  |
| `lesson_progress`       | `user_id, lesson_id, completed, completed_at, last_activity_at`                                                            |
| `video_progress`        | `user_id, lesson_id, position_seconds, duration_seconds, updated_at`                                                       |

约束：

- `course.access_policy` 只允许 `free/restricted`。
- `course_teacher(course_id, teacher_user_id)` 唯一；教师用户必须当前拥有 `teacher` 角色。
- `chapter(course_id, sort_order, id)` 和 `lesson(chapter_id, sort_order, id)` 支持稳定排序。
- `submission(assignment_id, user_id, attempt_no)` 唯一；每次提交都是新记录。
- `submission_review(submission_id, created_at, id)` 保留每次批改；当前批改是最新未失效记录。
- `lesson_progress(user_id, lesson_id)` 和 `video_progress(user_id, lesson_id)` 唯一；资格过期不删除进度。
- 免费课程可记录进度，V1 不允许创建人工批改。

## 课程访问资格

`course_access_grant` 是权威历史，每次赠送、订单购买或补偿延期各一条：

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

- 订单来源使用部分唯一索引 `(source_type, source_id)`，保证重复确认不产生第二条资格。
- 有效资格要求 `revoked_at IS NULL AND starts_at <= now < expires_at`。
- 新增 N 天时，起点为 `max(now, 用户该课程未撤销资格的最晚 expires_at)`，终点为起点加 N 天。
- 退款只撤销对应订单的资格记录。已产生的后续资格时间区间不回写、不压缩；这是为了保持历史事实不可变。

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

## 媒体、附件与审计

| 表             | 关键字段                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `media_asset`  | `kind, bucket_class, title, source_key, manifest_key, status, error_code, error_message, duration_seconds, size_bytes, deleted_at` |
| `media_job`    | `asset_id, kind, status, attempts, lease_owner, lease_expires_at, error_code, error_message, started_at, finished_at`              |
| `audit_log`    | `actor_id, action, resource_type, resource_id, before_json, after_json, ip, user_agent, created_at`                                |
| `system_alert` | `type, severity, status, message, detected_at, resolved_by, resolved_at`                                                           |

- `media_job(status, lease_expires_at, created_at, id)` 支持任务领取。
- `audit_log(resource_type, resource_id, created_at)` 和 `audit_log(actor_id, created_at)` 支持追溯。
- 审计日志至少保留两年，应用 API 不提供修改或删除。

## 必须的事务边界

- 课程订单确认、课程资格创建和审计。
- 整单退款登记、对应资格撤销和审计。
- 角色与角色权限变更、必要 Session 撤销和审计。
- 最后一名有效管理员校验与角色更新。
- 媒体任务领取和租约写入。
- 站点内容发布/回滚、版本更新和审计。

R2 操作不能加入数据库事务。使用确定性对象 Key、可重试写入和数据库状态补偿。
