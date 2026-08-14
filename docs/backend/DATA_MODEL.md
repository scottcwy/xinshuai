# PostgreSQL 数据模型

> 状态：身份/RBAC、课程、学习、提交、订单、审计、固定站点内容 Schema、结构化公开内容和商务留言已为 `REQUIRED / VERIFIED`；媒体基础与入口元数据、上传幂等/槽位租约、容量快照表、管理媒体上传、Media Worker、HLS、播放授权和内部容量采集命令已为 `REQUIRED / FROZEN / IMPLEMENTED`。生产 Schema 以 `schema.postgres.ts` 为准，后续迁移必须与本文件及 API.md 同步。

当前用户资料、邮箱变更、有效权限读取和完整用户管理补齐契约已为 `REQUIRED / VERIFIED`。

Submission 媒体绑定与 Assignment Version 共用限制：媒体合计最多 100 个/合计 1 GB（不设单文件上限）；资产 pending 认领、submission 和 `submission_attachment` 写入在同一事务完成。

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

- `user.email` 唯一；`email_verification_enabled=true` 时，学习和管理 API 要求 `email_verified=true`；策略关闭时 active 未验证用户可以按当前 Session 和 RBAC 使用授权 API，但 `email_verified` 始终保持真实状态。
- 管理员创建账号（`POST /api/admin/users`，账号=邮箱）不新增任何表：同一事务内写入 `user`（`email_verified=true`、`is_active=true`、无角色）与 `account`（`provider_id='credential'`、`account_id=user_id`，密码哈希来自 `better-auth/crypto` 的 `hashPassword`，不落明文），并写 `user.created` 审计（`after` 只含 `emailHash/name/emailVerified`）。管理员背书例外：该入口置 `emailVerified=true` 属于管理员身份授予，不视为伪造；`user.email` 唯一约束兜底并发重复。
- `role.name` 唯一；`admin/teacher` 的 `is_system=true`，不得删除或修改内部名称，其权限映射由代码初始化同步且 API 不可修改。
- `permission.code` 唯一，Dashboard 无写入权限码的能力。
- `role_permission(role_id, permission_id)` 和 `user_role(user_id, role_id)` 唯一。
- 移除角色后撤销受影响用户的活动 Session；始终保留至少一名有效管理员。
- 有效角色要求 `role.status=active` 且 `user_role.expires_at` 为空或晚于当前时间；只有存在有效 `admin/teacher` 管理角色时才汇总有效权限，否则当前用户权限投影返回空集合。通过门禁后只汇总未软删除且仍存在于代码注册表的权限码。
- 邮箱变更 pending 复用 `verification`，TTL 固定为 1 小时，同一用户新请求原子替换旧请求。成功验证一次性消费记录；已占用邮箱或邮件发送失败不保留可消费 pending。
- 邮箱变更尝试次数通过 PostgreSQL 审计/verification 时间记录判断，不新增 Redis 限流状态。

## 课程与教学

| 表                              | 关键字段                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `course`                        | `title, category, excerpt, content_html, cover_asset_id, access_policy, access_days, is_published, sort_order, deleted_at`                                                                                                |
| `course_version`                | `course_id, version_no, draft_version, title, category, excerpt, content_html, cover_asset_id, access_policy, access_days, sort_order, snapshot_json, created_by, created_at`                                             |
| `course_teacher`                | `course_id, teacher_user_id, assigned_by, created_at`                                                                                                                                                                     |
| `chapter`                       | `course_id, title, sort_order, unlock_day (default 1), deleted_at`                                                                                                                                                        |
| `lesson`                        | `chapter_id, title, description, video_asset_id, assignment_id (legacy), is_required, sort_order, deleted_at`                                                                                                             |
| `lesson_assignment`             | `lesson_id, assignment_id, sort_order, created_by, created_at`                                                                                                                                                            |
| `assignment`                    | `course_id, name/content_html/content_text (legacy mirror), current_version_id, published_version_id, available_from, due_at, max_attempts, created_by, deleted_at`                                                       |
| `assignment_version`            | `assignment_id, version_no, name, content_doc, document_schema_version, change_note, created_by, created_at`                                                                                                              |
| `assignment_version_attachment` | `assignment_version_id, asset_id, type(image\|video\|attachment), title, sort_order, created_at`（type 由 `media_asset.kind` 派生）                                                                                       |
| `submission`                    | `assignment_id, assignment_version_id, user_id, attempt_no, content_html, content_doc, document_schema_version, is_late, submitted_at`                                                                                    |
| `submission_attachment`         | `submission_id, asset_id, original_name, size_bytes, created_at`（读取时关联 `media_asset` 返回 mime/kind/status）                                                                                                        |
| `submission_review`             | `submission_id, reviewer_id, grade(0..100), feedback, feedback_doc, created_at, invalidated_at, invalidated_by, invalidation_reason`                                                                                      |
| `media_upload_session`          | `actor_id, kind, asset_id, bucket_class, source_key, original_name, mime_type, declared_size_bytes, status, upload_id, scope_type, scope_id, expires_at, confirmed_at, error_code, error_message, created_at, updated_at` |
| `lesson_progress`               | `user_id, lesson_id, completed, completed_at, last_activity_at`                                                                                                                                                           |
| `video_progress`                | `user_id, lesson_id, position_seconds, duration_seconds, updated_at`                                                                                                                                                      |

约束：

- `course.access_policy` 只允许 `free/restricted`。
- `course_version(course_id, version_no)` 唯一；每次发布追加一份包含课程、章节、小节和教师 ID 的不可变 JSON 快照，历史版本不覆盖。
- `course_teacher(course_id, teacher_user_id)` 唯一；教师用户必须当前拥有 `teacher` 角色。
- `chapter(course_id, sort_order, id)` 和 `lesson(chapter_id, sort_order, id)` 支持稳定排序。
- `lesson_assignment(lesson_id, assignment_id)` 是小节与作业的正式 M:N 关联，`sort_order` 决定发布快照和学员小节详情中的顺序；绑定的作业必须属于同一课程。
- 现有 `lesson.assignment_id` 和 `uq_lesson_assignment_active` 是扩展收缩期间的 legacy 兼容字段/约束；发布快照和学员读取以 `lesson_assignment` 为主，但当前管理端课程详情仍会读写 `lesson.assignment_id`。在管理端迁移到 `assignmentIds[]` 并完成旧数据核对前，不得删除它们或把它们描述成仅供迁移使用。
- `assignment.name/content_html/content_text` 是旧消费者仍可读取的镜像字段；作业名称和正文的正式真源是 `assignment_version`，新服务逻辑不得维护第二份独立内容。
- `assignment.course_id` 是作业归属的唯一课程边界；`assignment_version` 是名称和正文的正式真源，Assignment 上的旧列只能作为兼容镜像，不得维护第二份独立内容。
- `assignment_version(assignment_id, version_no)` 唯一；发布和恢复都通过不可变版本行推进指针，不覆盖历史版本。
- `assignment_version_attachment(assignment_version_id, asset_id)` 唯一；附件只能引用 ready 媒体，历史版本引用的媒体不能删除。删除作业时（assignment-media-lifecycle-fix-v1 §4.2），“无提交历史版本”的附件行被同事务 hard delete（审计 `releasedMediaCount`），有提交历史的版本保留附件行；被保留版本/提交引用的媒体仍不可删除。
- `submission(assignment_id, user_id, attempt_no)` 唯一；每次提交都是新记录。
- `submission.assignment_version_id` 固定提交实际对应的发布版本；`is_late` 在创建时根据 `due_at` 写入，之后不可变。
- `submission.content_doc` 是提交正文真源（Tiptap JSON，与作业正文同一白名单），`content_html` 保留为服务端生成的兼容投影；`document_schema_version` 记录文档 schema 版本。
- `assignment_version_attachment.type` 扩展为 `image|video|attachment`（从 `media_asset.kind` 派生，只有一个类型真源）；PDF 通过 `media_asset.mime_type` 区分，不再靠扩展名猜测。
- `media_upload_session` 记录作业媒体直传会话（非视频 completed、视频 pending→completed/cancelled/failed/expired），包含服务端生成的 `source_key`、声明大小与作用域（`scope_type='assignment', scope_id=assignmentId`）；管理后台视频使用 `scope_type='admin-media', scope_id=assetId`。`upload_id` 列预留，当前取消分片由客户端 `cancelTask` + COS 生命周期规则兜底；过期会话与未绑定资产由清理任务处理。
- `submission_review(submission_id, created_at, id)` 保留每次批改；当前批改是最新未失效记录。
- `submission`、`submission_attachment` 和 `submission_review` 不级联删除；历史事实只能追加或由失效时间标记排除。
- 创建 submission 时必须在同一事务中从 `content_doc` 提取媒体引用并校验 owner、未绑定状态、重复 ID、数量与大小（合计最多 100 个/合计 1 GB，无单文件上限），写入绑定后清除对应 `media_asset.pending_expires_at`；失败不得留下部分 submission 或部分绑定。
- `lesson_progress(user_id, lesson_id)` 和 `video_progress(user_id, lesson_id)` 唯一；资格过期不删除进度。
- `lesson_progress` 的 `completed` 默认 `false`；`completed_at` 只在首次完成时写入，普通进度上报（position-only）不得清空；**显式取消完成（`completed: false`）除外**，可清空 `completed` 与 `completed_at`。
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

`system_alert` 保存由备份、Worker、媒体失败、容量检查和商务留言通知失败产生的可处理告警。Dashboard 只能读取和解决，不能创建、修改消息或删除历史。

| 字段                       | 语义                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `type`                     | `backup_failure/worker_heartbeat/media_failure/capacity_threshold/inquiry_notification_failure` |
| `severity`                 | `info/warning/critical`                                                                         |
| `status`                   | `open/resolved`                                                                                 |
| `message`                  | 脱敏后的管理员可见消息，服务端最多 2000 字符                                                    |
| `detected_at`              | 告警发现时间                                                                                    |
| `resolved_by, resolved_at` | 解决操作人和时间，可为空                                                                        |

`system_alert(status, detected_at)` 和 `system_alert(type, detected_at)` 支持当前告警列表；解决使用行锁和条件状态更新，并在同一事务内写 `alert.resolve` 审计。

## 站点内容

| 表                           | 关键字段                                                                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `site_content_document`      | `key, draft_json, schema_version, version, updated_by, updated_at`                                                                                                 |
| `site_content_version`       | `document_id, version, content_json, published_by, published_at, source_version_id`                                                                                |
| `portfolio_case`             | `category, classification, title, client, completed_month, lead, cover_image_asset_id, video_asset_id, overview, sections_json, sort_order, is_active, deleted_at` |
| `team_member`                | `name, role, location, experience, education, honors, bio, experience_items_json, portrait_image_asset_id, sort_order, is_active, deleted_at`                      |
| `team_member_portfolio_case` | `member_id, case_id, sort_order`                                                                                                                                   |
| `brand`                      | `name, logo_image_asset_id, website_url, sort_order, is_active, deleted_at`                                                                                        |
| `social_account`             | `name, logo_image_asset_id, url, sort_order, is_active, deleted_at`                                                                                                |
| `inquiry`                    | `email, name, company, service, budget, message, dedupe_key, is_read, read_at, notification_status, notification_error_code, deleted_at, purge_after`              |

- `post` 表复用为 AI Hot RSS 资讯载体（不新增业务表、不迁移）：`type='ai-hot'`、`slug='ai-hot-'+md5(link)` 确定性判重、`categories` 列复用为 RSS 条目原文链接（仅 ai-hot 类型使用）、`content` 存原始 HTML 摘要；写入者为现有系统 admin 账号。link 仅接受 http/https，非 http(s) 条目在解析与写入两处跳过。
- V1 仅中文，模型不包含 `locale`。
- `site_content_document.key` 唯一且只允许 `site-config/home-content`。
- 公开内容通过文档指向的当前发布版本读取；回滚生成新发布版本，不删除历史。
- `site-config/home-content` 的字段级 JSON Schema 以 API.md 为准；每个发布版本保存其 `schema_version`，V1 固定为 `1`，不接受组件、CSS、HTML 模板或任意 section type。
- 案例、团队、品牌和社交账号统一创建为 `is_active=false`；`is_active=true` 表示立即公开，不进入站点内容版本体系。
- `team_member_portfolio_case(member_id, case_id)` 唯一；团队作品只能引用案例，不能直接公开裸媒体资产。
- 所有公开图片外键必须引用 `kind=image, bucket_class=public-assets, status=ready` 且未删除的资产；案例和课程小节视频必须引用 source 与 manifest Key 均归属同一资产的 ready 私有课程 HLS 资产，不能引用 `assignment-media/` 直传视频。
- `inquiry.dedupe_key` 保存规范化内容 hash；蜜罐字段 `website` 不落库。软删除时设置 `purge_after=deleted_at+30 days`；未删除记录的最晚清理时间为 `created_at+365 days`。

## 媒体、附件与审计

| 表                          | 关键字段                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `media_asset`               | `kind, bucket_class, title, source_key, manifest_key, status, original_name, mime_type, sha256, created_by, owner_user_id, pending_expires_at, error_code, error_message, duration_seconds, size_bytes, deleted_at` |
| `media_job`                 | `asset_id, kind, status, attempts, lease_owner, lease_expires_at, next_attempt_at, error_code, error_message, started_at, finished_at`                                                                              |
| `media_upload_request`      | `actor_id, endpoint_scope, idempotency_key, preflight_hash, request_hash (nullable until file hash exists), kind, status, response_status, response_json, lease_expires_at, expires_at, created_at, updated_at`     |
| `worker_heartbeat`          | `worker_name, worker_id, last_seen_at, metadata_json`                                                                                                                                                               |
| `storage_capacity_snapshot` | `public_assets_bytes, course_media_bytes, attachments_bytes, backups_bytes, total_bytes, collected_at`                                                                                                              |
| `audit_log`                 | `actor_id, action, resource_type, resource_id, before_json, after_json, ip, user_agent, created_at`                                                                                                                 |
| `system_alert`              | `type, severity, status, message, detected_at, resolved_by, resolved_at`                                                                                                                                            |
| `rate_limit_event`          | `key, created_at`（`id` 为 uuid 主键；`key, created_at` 组合索引 + 迁移 0020 新增 `created_at` 单列索引；批次 B 通用共享限流事件表）                                                                                |

- `media_job(status, lease_expires_at, created_at, id)` 支持任务领取。
- `media_asset.source_key` 必须与 `bucket_class` 的三类命名空间匹配；不接受路径穿越片段或相似前缀。
- `media_job.attempts` 取值为 `0..4`；自动重试只允许在未达到 `4` 次时进行，`running` 必须持有未过期租约。非最终失败写入 `next_attempt_at`（指数退避：attempts 1→30s、2→2min、3→5min），`pending` 任务在 `next_attempt_at` 之前不可领取，领取时清空该字段；`MEDIA_WORKER_TIMEOUT`（Worker 中断/部署接管）不进入退避，立即允许其他 Worker 接管。
- 对 `source_key` 属于 `media/source/{assetId}/...` 的课程转码视频，`ready` 是对象状态不变量：远端 manifest 必须可读取，源对象、`manifest_key` 指向的对象和 manifest 引用的全部 HLS 分片都必须存在且可确认。HLS generation 包含 `jobId + attempt`，使租约接管前后的产物与补偿清理互不覆盖，并可追溯到任务历史；读取兼容历史确定性路径。检查失败时 `manifest_key` 清空，资产保持 `processing` 或进入 `failed`，`error_code/error_message` 与对应 `media_job` 历史同时保留。新管理视频 confirm 先保持 `processing`，由 `transcode` 任务完成 HLS 后才成为 `ready`。
- `media_job` 是追加历史；自动重试沿用同一任务的 attempts，人工重试追加新的 `pending` 任务，不覆盖失败任务。任务耗尽时资产保持 `failed` 并追加 `media_failure` 告警。
- `assignment-media/{userId}/{assetId}/...` 是作业视频原文件直传命名空间；confirm 只创建 `video-scan` 任务并保持资产 `processing`，Worker 完成安全扫描和 FFprobe 后才写 `ready`，不能被课程 HLS reconciliation 改写。
- `media_asset.kind` 只允许 `image/video/attachment`。管理媒体使用 `created_by`；附件同时使用 `owner_user_id`，其他类型的 `owner_user_id` 为空。
- 历史遗留附件对象 Key 固定为 `attachments/{userId}/{assetId}/original.{ext}`（上传端点已移除，仅存量清理），具有 `pending_expires_at` 但没有 assignment scope，因此不能绑定作业提交。可提交媒体使用 `assignment-media/{userId}/{assetId}/original.{ext}`，由 `media_upload_session(scope_type='assignment', scope_id=assignmentId)` 记录归属；创建 submission 时在同一事务认领资产、写 `submission_attachment` 并清空 pending TTL，不移动对象。
- `media_upload_request(actor_id, endpoint_scope, idempotency_key)` 唯一，保留 24 小时；同表的 processing 记录和 `lease_expires_at` 同时用于全局上传并发租约，不使用进程内计数。
- confirm 在同一事务锁定上传会话和资产，先复用该资产已有的 pending/running job，再创建唯一初始 job；重复 confirm 不重复创建任务。`media_job` 仍保留追加历史语义以支持人工重试，因此不增加破坏重试历史的全局唯一约束。
- `worker_heartbeat(worker_name)` 唯一；Media Worker 定期 upsert。目标监控根据 `last_seen_at` 判定超过 2 分钟无心跳，但仓库当前只写入心跳，stale 检测、告警和通知尚未接线。
- `rate_limit_event(key, created_at)` 支持通用 PostgreSQL 共享限流（批次 B，B1/B2）：同 key 用 `pg_advisory_xact_lock(hashtext(key))` 串行化后统计窗口内事件数，超限不插入；滑动窗口，数据库错误 fail-open。认证限流与各写接口限流共用该表。迁移 0020（forward-only）新增 `idx_rate_limit_event_created`（`created_at`），供 `scripts/cleanup-rate-limit-events.mjs` 按 7 天窗口 ctid 分批删除旧事件（每批 ≤10000，失败 fail-open），避免全表扫描与长事务/长锁。
- 容量采集每次成功只追加一条 snapshot；失败不写零值。`collected_at DESC, id DESC` 支持内部运维分析；30 分钟周期调用由外部 scheduler 负责。
- `audit_log(resource_type, resource_id, created_at)` 和 `audit_log(actor_id, created_at)` 支持追溯。
- 审计日志至少保留两年，应用 API 不提供修改或删除。

容量采集器分页列举三个对象存储 Bucket，并按 Key 前缀汇总公开资源、课程媒体、附件和备份。`evaluateBucketCapacity` 继续计算总预算和 80%/90% 告警级别；快照仅用于内部运维，不阻断上传或数据库备份。

## 必须的事务边界

- 课程订单确认、课程资格创建和审计。
- 整单退款登记、对应资格撤销和审计。
- 角色与角色权限变更、必要 Session 撤销和审计。
- 最后一名有效管理员校验与角色/用户状态更新：按稳定顺序锁定有效 admin 映射及对应用户后重新计算。
- 用户状态真实变更、目标用户 Session 撤销和审计。
- 邮箱变更 pending 替换；验证成功时 pending 消费、邮箱切换、全部 Session 撤销和审计。
- 媒体任务领取和租约写入。
- 上传幂等键占用、文件接收前的 `preflight_hash`/槽位租约和完整文件 `request_hash` 更新。
- submission 创建、附件绑定和 pending 到期时间清除。
- 站点内容发布/回滚、版本更新和审计。

R2 操作不能加入数据库事务。使用确定性对象 Key、可重试写入和数据库状态补偿。
