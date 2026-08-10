# 课程封面公开渲染契约 v1

> 状态：`FROZEN`

- 目标：admin 为课程配置的封面图片（`course_version.cover_asset_id`）在公开学院目录、学员课程列表与课程详情接口中解析为可公开访问的 `{ id, url }`，并在学院页与学习中心课程卡中真实渲染；无封面或资产不可用时回退到既有占位。
- 实现状态：公开/学员接口解析与前端渲染：`IMPLEMENTED`；契约测试与文档同步：`IMPLEMENTED`。

## 范围 / 边界

### 范围

- 公开课程接口 `GET /api/public/courses`、`GET /api/public/courses/:courseId` 的封面字段投影。
- 学员课程接口 `GET /api/me/courses`、`GET /api/me/courses/:courseId` 的封面字段投影。
- 学院页（`/academy`）课程卡与学习中心（`/learn`）课程卡的封面渲染。
- 封面只接受 `bucketClass=public-assets`、`kind=image`、`status=ready`、未软删除的媒体资产；URL 由 `getPublicAssetUrl(sourceKey)` 生成。

### 非目标

- 不修改 admin 写接口：admin 仍保存 `coverAssetId` 原始资产 ID。
- 不新增可枚举的 `/api/public/media-assets/:assetId` 接口，不返回 R2 Key、COS Key 或私有媒体地址。
- 不修改课程详情页（`/learn/courses/:courseId`）布局；该页本次不新增封面展示位。
- 不修复同类未渲染图片问题（首页 hero 图、社媒 logo、站点 logo 页头/学习中心/登录壳），另立任务处理。
- 不改变视频播放契约（HLS、播放 token 与 `videoAssetId` 的隐藏规则不变）。

## 数据 / 接口

- 字段：`coverAssetId` 从公开与学员课程接口的响应中移除，替换为 `coverImage: { id, url } | null`。
- `id` 为资产 ID；`url` 为公开 COS/R2 图片地址；资产未配置、非公开图片、非 ready 或已删除时返回 `null`。
- 其余字段（`id, title, category, excerpt, accessPolicy`、学员侧的 `courseVersionId / accessState`、详情侧的 `chapters`）保持不变。
- 目录摘要仍不包含小节描述、`contentHtml`、`assignmentId`、作业答案、`videoAssetId`、`accessDays`、HLS 地址或播放 token。
- 权威字段清单以 `docs/backend/API.md` 为准；本契约取代其此前“公开课程 `coverAssetId` 契约保持不变、接口不返回 URL”的旧约定。

## 验收

- [ ] 已发布且配置了有效公开封面的课程，公开列表与详情返回 `coverImage: { id, url }`，URL 可公开访问。
- [ ] 未配置封面、资产非 ready、非公开 bucket 或已删除时，接口返回 `coverImage: null`，不报错。
- [ ] 学院页课程卡在配置封面时渲染真实图片，未配置时保留原占位，两种状态 CLS 布局一致。
- [ ] 学习中心课程卡在配置封面时渲染真实图片，未配置时保留原 BookOpen 占位。
- [ ] 学员接口与公开接口返回同一封面契约，admin 接口仍为 `coverAssetId`。
- [ ] 不暴露 R2/COS Key、私有媒体地址、HLS 地址或播放 token；不新增公开媒体枚举接口。
- [ ] `pnpm check` 与 `pnpm build` 通过。

## 权威实现位置

- 公开投影：`src/modules/courses/public-policy.ts`、`src/modules/courses/public-service.ts`
- 学员投影：`src/modules/learning/service.ts`
- 图片解析：`src/modules/public-content/media.ts`（`publicImageMap` / `requirePublicImage`）
- 前端类型：`src/lib/learner-academy.ts`
- 前端渲染：`src/blocks/staraigc/academy-page.tsx`、`src/components/learner/course-card.tsx`
- 契约测试：`tests/backend/public-course-contract.test.mjs`
