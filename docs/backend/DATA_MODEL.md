# PostgreSQL 数据模型

## Schema 原则

- 生产权威模板为 `src/config/db/schema.postgres.ts`。
- 金额使用整数分，时间使用带时区时间戳或统一 UTC。
- 业务主键保持项目现有字符串 ID 约定。
- 历史订单、授权、进度、提交和审计数据不得级联删除。
- 内容和媒体采用 `deleted_at` 软删除。
- 状态字段使用受控字符串，并由服务层状态机校验。

## 核心实体

| 表                          | 关键字段                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `user`                      | 增加 `username, phone, is_active`，复用 better-auth 用户                                                              |
| `role/user_role/permission` | 复用现有 RBAC                                                                                                         |
| `course`                    | `title, category, excerpt, content_html, cover_image, price_cents, access_days, is_published, sort_order, deleted_at` |
| `chapter`                   | `course_id, title, sort_order, deleted_at`                                                                            |
| `lesson`                    | `chapter_id, title, description, video_asset_id, assignment_id, is_required, sort_order, deleted_at`                  |
| `assignment`                | `name, content_html, content_text, deleted_at`                                                                        |
| `submission`                | `assignment_id, user_id, content_html, attachments_json, grade, feedback, reviewed_by, reviewed_at, version`          |
| `course_access`             | `course_id, user_id, granted_at, expires_at, source, order_id, revoked_at, granted_by, reason`                        |
| `course_order`              | `user_id, course_id, amount_cents, status, payment_method, external_trade_no, confirmed_by, paid_at, refunded_at`     |
| `site_content_document`     | `key, locale, draft_json, published_json, schema_version, version, published_at, updated_by, updated_at`              |
| `portfolio_case`            | 案例字段、`video_asset_id, sort_index, deleted_at`                                                                    |
| `team_member`               | 团队字段、`work_experience_html, sort_order, is_active, deleted_at`                                                   |
| `team_member_portfolio`     | `team_member_id, plain_video_id, sort_order`                                                                          |
| `brand`                     | `name, logo, sort_order, is_active, deleted_at`                                                                       |
| `social_account`            | `name, logo, link, sort_order, is_active, deleted_at`                                                                 |
| `inquiry`                   | 联系人字段、`dedupe_key, is_read, read_at, deleted_at`                                                                |
| `lesson_progress`           | `user_id, lesson_id, completed, completed_at, last_activity_at`                                                       |
| `video_progress`            | `user_id, lesson_id, position_seconds, duration_seconds, updated_at`                                                  |
| `media_asset`               | `kind, title, source_key, manifest_key, status, error_code, error_message, duration_seconds, deleted_at`              |
| `media_job`                 | `asset_id, kind, status, attempts, lease_owner, lease_expires_at, error_code, error_message, started_at, finished_at` |
| `audit_log`                 | `actor_id, action, resource_type, resource_id, before_json, after_json, ip, user_agent, created_at`                   |

通用 SaaS 的 `order`、`subscription` 和 `credit` 表继续存在，但不与课程授权关联。课程线下订单使用独立 `course_order`，避免把两套状态机塞进同一张表。

## 关系

```text
user ──< user_role >── role ──< role_permission >── permission
user ──< course_access >── course ──< chapter ──< lesson
lesson ── assignment_id ──> assignment ──< submission >── user
user ──< lesson_progress >── lesson
user ──< course_order >── course
media_asset ──< media_job
plain_video ──< team_member_portfolio >── team_member
```

## 必要约束和索引

- `user.username`、`user.email` 唯一。
- `course(is_published, sort_order, id)`。
- `chapter(course_id, sort_order, id)`。
- `lesson(chapter_id, sort_order, id)`。
- `submission(assignment_id, reviewed_at, id)`。
- `course_access(user_id, course_id)` 唯一；历史变化通过审计记录保存。
- `course_order(status, created_at)`。
- 非空 `course_order.external_trade_no` 唯一。
- `site_content_document(key, locale)` 唯一，`key` 只允许 `site-config` 和 `home-content`。
- `inquiry(is_read, created_at)`。
- `media_job(status, lease_expires_at, created_at)`。
- `audit_log(resource_type, resource_id, created_at)` 和 `audit_log(actor_id, created_at)`。
- 所有外键和频繁使用的 `deleted_at` 建索引。

## 状态机

### 线下订单

```text
pending ──confirm──> paid ──refund-recorded──> refunded
pending ──cancel───> cancelled
```

确认收款事务：条件锁定 `pending` 订单，写操作流水，更新为 `paid`，upsert 课程授权，写审计日志后提交。退款登记事务：条件锁定 `paid` 订单，更新为 `refunded`，撤销课程授权，写审计日志后提交。

### 媒体资产

```text
processing ──job success──> ready
processing ──final failure──> failed
failed ──manual retry──> processing
```

### 媒体任务

```text
pending -> running -> succeeded
pending -> running -> retrying -> running
pending/running/retrying -> failed
```

任务通过租约持有。Worker 崩溃后，租约到期的 `running` 任务可以重新领取。

### 作业提交

`reviewed_at IS NULL` 表示待批改，非空表示已批改。允许再次批改，但 `version` 必须递增并写审计记录。

## 事务边界

必须在单个 PostgreSQL 事务中完成：

- 线下订单确认与课程授权。
- 线下退款登记与课程授权撤销。
- 角色变更与活动 Session 撤销。
- 媒体任务领取与租约写入。
- 批改版本检查、更新和审计。
- 首页内容发布、版本递增和审计。

R2 操作不能加入数据库事务。采用确定性对象 Key、可重试写入和数据库状态补偿，避免重复对象和不可追踪文件。
