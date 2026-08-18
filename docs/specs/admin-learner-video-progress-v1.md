# 后台学员课程观看进度明细 V1

> 状态：`ACTIVE`（2026-08-18 冻结：方案 A + E2E + 组件位置 + 分页弹窗；同日按审查修订：补 E2E ready 视频种子前置、时长未知边界、FRONTEND.md 免同步。同日二次修订：列表新增课程级总进度 `courseWatchPercent`，「状态」与「最近活动」合并为单列，未选课程不再渲染空表格，列表 `lastActivityAt` 统一输出带时区时间）

## 目标

后台按课程查看学员的「视频观看进度」：以**百分比 + 按章节分组**的形式展示每个学员在各小节的观看位置。数据复用现有 `lesson_progress / video_progress` 采集结果，**不新增学员端采集链路、不新增表**。

## 范围 / 边界

### 范围（REQUIRED）

1. 新接口 `GET /api/admin/learner-progress/:userId?courseId=&page=&pageSize=`：返回该学员在该已发布课程下的**逐节观看明细**，**分页扁平列表**，按章节 `sortOrder`、小节 `sortOrder`、`lessonId` 排序；每行携带 `chapterId / chapterTitle` 供前端在当前页内按章节分组展示。
2. 返回**全部已发布小节**（含未观看小节，未观看显示 0%/未开始），不是只返回有活动的小节。
3. 每行字段：`lessonId / title / isRequired / completed / completedAt / positionSeconds / durationSeconds / watchPercent / lastActivityAt / videoUpdatedAt / chapterId / chapterTitle`。
4. 权限与越权防护：`requireCoursePermission(request, courseId, 'progress.read')`；并校验目标学员存在该课程的访问资格或活动事实（沿用现有 `candidate` 表达式），禁止按任意 `userId` 枚举其他学员；无访问事实的 `userId` 返回 404。
5. 后台 UI：`/admin/learner-progress` 列表每行新增「查看详情」，打开明细弹窗：
   - **弹窗内分页**（复用 `DataTable` 分页范式，默认 pageSize 20）；
   - 当前页内按章节分组展示逐节进度条（百分比）+ 完成标记 + 最近观看时间；
   - 历史学员（`accessState='historical'`）同样可见；
   - 未观看小节显示「未观看」；`durationSeconds` 未知时显示「0 秒 / 未知%」（上报层约束见下），不做除零。
6. 汇总信息（`status / accessState / requiredLessons / completedRequiredLessons / pendingAssignments / lastActivityAt`）直接复用列表行数据，明细接口不重复返回。
7. 列表接口新增 `courseWatchPercent`：课程级观看总进度，公式为 `durationSeconds 总和 > 0 ? min(100, round(累计 positionSeconds ÷ 累计 durationSeconds × 100)) : null`；只统计已发布快照中绑定了视频资产且时长已知的小节，未观看小节 position 按 0 计入，无视频小节的课程返回 `null`。
8. 列表 UI：新增「课程进度」列（进度条 + 百分比，与明细弹窗视觉一致）；「状态」与「最近活动」合并为「状态 / 最近活动」单列（徽章 + 时间小字）；未选课程时不渲染空表格，仅保留课程/状态筛选与引导空态（避免「请选择课程」与空表格并存）。
9. 列表 `lastActivityAt` 统一输出带时区时间（`AT TIME ZONE 'UTC'`），与逐节明细接口同源，消除两个页面同一活动相差 8 小时的显示不一致。
10. E2E 测试：覆盖「学员上报观看位置 → 后台详情显示对应百分比」、分页翻页、权限边界（教师只能查看自己绑定的课程）。
11. **E2E 前置（测试基建，必须落实）**：当前 E2E 环境（`playwright.config.ts` webServer）只有 app + 模拟 R2，**无媒体 worker、无 ready 视频资产**；而小节绑定视频强制 `media_asset.status='ready'` + `bucketClass='private-business'` + 合法 HLS `sourceKey/manifestKey`（`src/modules/courses/content-service.ts` `assertCourseVideoAsset`），picker 只查 `status='ready'`。因此 E2E 必须**向 E2E 数据库 seed ≥3 个 ready 视频资产**（含合法 `sourceKey/manifestKey`、`durationSeconds` 已知、kind=video），作为建课绑定视频小节的种子；seed 走测试基建（`scripts/prepare-playwright-seed.mts` 扩展或测试内 DB 直写），**不得改管理 API 造 ready 资产**。

### 非目标（DECIDED 边界）

- 不新增学员端采集：继续使用现有 `PUT /api/me/lessons/{lessonId}/progress`（12s 节流 + keepalive）与 `video_progress` 表。
- 不改变完成判定：`completed` 仍以 `lesson_progress.completed` 为准；「看完视频自动完成」不在本期。
- 不新增导出 CSV、趋势图、实时观看、异常告警。
- 不修改现有 `GET /api/admin/learner-progress` 列表接口、字段与分页语义。
- 不引入新依赖、新状态管理、新图表库、新全局样式。
- 不通过修改管理 API 或放宽媒体就绪校验来「制造」ready 视频资产；E2E 就绪资产只由测试种子提供。

## 数据 / 接口

- 权威接口字段清单以 `docs/backend/API.md` 为准；本 spec 冻结新增接口：
  - `GET /api/admin/learner-progress/:userId?courseId=&page=&pageSize=`
  - 使用标准分页 envelope（`respPage`：`items / total / page / pageSize`），page 默认 1，pageSize 默认 20、上限 100，响应 `Cache-Control: no-store`。
- `watchPercent` 定义：`durationSeconds > 0 ? min(100, round(positionSeconds / durationSeconds * 100)) : null`。
- `positionSeconds` 取自 `video_progress`，`durationSeconds` 取自 `media_asset.durationSeconds`（与学员端 `listCourseProgress` 同源）；课程结构取自已发布快照，不读取未发布草稿。
- 时长未知边界：上报层 `assertPositionWithinDuration` 在 `durationSeconds` 未知时只允许 `positionSeconds = 0`，因此 UI 的「位置秒数」分支实际只会显示 0 秒、百分比显示「未知」；spec 不要求绕过该约束。
- 只读查询：不得 `insert / update / delete`。

## 页面与组件位置（权威实现位置）

- 列表页：`src/routes/admin/learner-progress.tsx`（新增「查看详情」操作列 + 弹窗状态）
- 明细弹窗组件：`src/routes/admin/-learner-progress-detail-dialog.tsx`（沿用 `-media-detail-dialog.tsx` / `-grading-review-dialog.tsx` 的 Dialog 范式；内部复用 `DataTable` 分页）
- 明细类型：`src/routes/admin/-learner-progress-types.ts`（扩展小节明细类型）
- 服务：`src/modules/progress/admin-service.ts`（新增 `listAdminLearnerLessonProgress`，只读）
- 接口：`src/routes/api/admin/learner-progress/$userId.ts`（新增；与现有 `learner-progress.ts` 平铺共存——仓库先例：`alerts.ts` + `alerts/$alertId/resolve.ts`，更强先例 `tickets.ts` + `tickets/$id.ts`）
- 权限/参数解析：`src/modules/progress/policy.ts`（如需扩展）
- 测试：`tests/backend/admin-learner-progress-contract.test.mjs`（契约）、`tests/e2e/admin-learner-progress.spec.ts`（新建 E2E）、`scripts/prepare-playwright-seed.mts`（扩展 E2E ready 视频种子）

## 验收

- [ ] `GET /api/admin/learner-progress/:userId?courseId=&page=&pageSize=` 返回分页扁平明细，含全部已发布小节；排序稳定；`total` 与已发布小节数一致。
- [ ] 权限边界：无访问事实的 `userId` 返回 404；教师仅能查询自己绑定的课程；未登录/无 `progress.read` 返回 401/403。
- [ ] `watchPercent` 边界正确：未观看=0%、时长未知=`null`（UI 显示「0 秒 / 未知%」）、`positionSeconds > durationSeconds` 已被上报层拦截。
- [ ] 后台列表每行有「查看详情」，弹窗按章节分组展示逐节进度（百分比 + 完成标记 + 最近观看时间），历史学员可见；弹窗翻页正确（含 pageSize=2 的跨页章节分组）。
- [ ] 列表每行展示「课程进度」列（进度条 + 百分比），未观看为 0%，无视频课程为「—」；「状态 / 最近活动」单列同时展示徽章与时间，列表与弹窗同一活动时间显示一致（均为本地时区）。
- [ ] 未选课程时页面只显示课程/状态筛选与「请选择课程」引导，不渲染空表格。
- [ ] E2E：测试种子提供 ≥3 个 ready 视频资产（合法 HLS key + durationSeconds）→ admin 建课绑定视频小节（≥3 个）→ 发布 → 授予 E2E Learner 资格 → 学员端上报观看位置 → 后台详情显示对应百分比且翻页正确；`pnpm test:e2e --project=desktop-1440` 通过。
- [ ] 契约测试扩展：只读断言、权限断言、新接口字段、分页与 `watchPercent` 公式。
- [ ] `pnpm check`、`pnpm build` 通过；`docs/backend/API.md` 同步更新新接口（`FRONTEND.md` 明确排除管理后台（`docs/FRONTEND.md` 当前不在前端复刻范围），**无需变更**）。
