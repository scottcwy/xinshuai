# 学员端课程学习区 Spec

## 0. 文档状态

- 状态：`ACTIVE SPEC / RELEASE BLOCKED`
- 日期：2026-07-21
- 目标应用：`shipany-tanstack`
- 目标路由：`/learn`
- 参考站点：`https://staraigc.cn/academy`、`https://academy.staraigc.cn`

本规格定义登录后的课程学习区，不改变官网 `/academy` 的公开介绍职责，也不把管理后台 `/admin` 变成学员页面。

### 0.1 实施门槛

当前页面结构和产品边界已经冻结，但以下事项均为 `REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER`，因此本文档不能标记为 `implementation-ready`：

- P0：`GET /api/me/course-access-grants` 增加 `courseId` 白名单筛选，供课程详情可靠显示有效期。
- P0 / Slice 2：Web 服务、反向代理和 CDN 对 playback manifest 路径执行 token 脱敏，生产 access log 不得记录原始 token。
- P1 / Slice 3：`createSubmission` 在事务内强制执行单次最多 5 个附件、总计不超过 200 MB，并补充契约测试。
- P1 / Slice 3：新增学员本人批改历史接口 `GET /api/me/submissions/:submissionId/reviews`。
- P0：`/learn`、课程详情和小节学习路由当前完全不存在。
- P0：公开课程 summary 不足以驱动现有 `/academy` 卡片；官网当前仍使用静态 `academyCourses` 和学院外链，后台发布不等于官网上架。

P0 不依赖“继续学习”或全局学习统计；这两项在聚合接口实现前整体隐藏。HLS 播放方案已经在本文冻结，但前端实现时仍需新增 `hls.js` 依赖。

## 1. 背景与结论

### 1.1 当前仓库现状

仓库当前没有 `/learn` 页面、学员端布局或学习组件，但后端学习能力已经存在：

- 学习目录：`GET /api/me/courses`
- 课程结构：`GET /api/me/courses/:courseId`
- 小节内容：`GET /api/me/lessons/:lessonId`
- 本人进度读取：`GET /api/me/courses/:courseId/progress`
- 本人进度写入：`PUT /api/me/lessons/:lessonId/progress`
- 课程视频播放授权：`POST /api/me/lessons/:lessonId/playback-token`
- 作业提交与历史：`/api/me/assignments/:assignmentId/submissions`
- 学员附件上传与下载授权：`/api/me/attachments`、`/api/me/submission-attachments/:attachmentId/download-token`
- 本人课程访问资格历史：`GET /api/me/course-access-grants`
- 本人资料：`GET/PATCH /api/me/profile`

学习、进度、播放授权、提交、附件和资格服务均有后端契约测试。前端本轮的主要工作是补齐页面、状态处理和 API 编排，而不是重新定义课程权限或媒体安全边界。

### 1.2 参考站观察

| 页面            | 已观察到的内容                                                                         | 对新页面的启示                                                    |
| --------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 官网 `/academy` | 只有学院介绍、课程即将上线和外链入口                                                   | 保留为公开营销页；学习端必须有自己的登录后入口                    |
| 学院 `/home`    | 顶部有首页、全部课程、账号菜单；首页有课程能力宣言、学习统计和精选课程                 | `/learn` 需要稳定的学习导航和可继续学习的课程入口                 |
| 课程卡          | 免费 Prompt 课可直接进入学习；受限课程显示价格并进入详情；已购短片课显示已购并进入学习 | 课程卡必须区分 `free`、有效受限资格和历史资格                     |
| 课程详情        | 标题、分类、节数、时长、课程目录、购买或进入学习                                       | 目录与小节状态是课程详情的主任务，不应只做展示卡片                |
| 章节页          | 面包屑、视频播放器、当前小节、标记已学完、上一节/下一节                                | 采用桌面目录 + 播放区、移动端抽屉目录的学习布局                   |
| 账号菜单        | 个人中心、我的订单、退出登录                                                           | 个人资料可保留；“我的订单”当前无有效页面，不能在 MVP 中假装已完成 |

本次观察只进行了登录、导航和读取，没有标记完成、提交作业、修改资料或退出登录。

### 1.3 参考站存在的问题

以下问题不能被前端用静态文案掩盖，应在课程数据或产品决策层处理：

- `AIGC短片实战营`显示 `35 节课`，但目录显示 15 个章节；`AI影视导演课`显示 8 节课，但目录显示 16 条。
- 多个课程详情的简介为空。
- 首页展示“作业提交、导师点评、项目实战、学习社群”，但学员端没有对应可进入的真实页面。
- “我的订单”菜单项点击后停留在个人中心，当前没有学员自己的订单读取 API。
- 章节页按钮文案“明天开启新的章节”暗示解锁规则，但后端当前只冻结了完成状态和前后导航，没有冻结按日期解锁规则。

新页面必须使用 API 返回的真实数量，不能把章节数改名为课程节数，也不能在缺少数据时显示 `0`、虚构评价或虚构学习统计。

## 2. 产品目标与范围

### 2.1 目标

让已登录用户完成以下闭环：

1. 看到自己可学习的免费课程和有效受限课程。
2. 从课程目录进入具体小节。
3. 播放课程视频或阅读文字内容。
4. 保存播放位置和完成状态，下一次能继续学习。
5. 查看有作业的小节要求，提交内容和附件。
6. 查看自己的历史提交和导师批改反馈。
7. 清楚知道课程资格是否有效、何时到期、资格失效后还能查看什么。

### 2.2 本期不做

- 在线支付、支付回调、购物车和自动购买。
- 学员创建或修改课程、章节、教师、作业或媒体。
- 教师批改台；教师能力继续使用 `/admin`。
- 学员之间的讨论区、私信和社区动态。
- 项目协作空间、项目文件管理和作品集发布。
- 企业微信自动入群、二维码有效期管理和群内机器人。
- MFA、自助注销和新增学生角色。
- 通过永久 R2 URL、裸媒体地址或前端自造 token 播放课程视频。

“项目实战”和“学习社群”可以在 P2 作为外部链接或配置化入口加入；在没有后端资源和真实链接前显示为不可用状态或不显示，不做空壳页面。

## 3. 业务规则

### 3.1 身份与术语

- 使用 better-auth Cookie Session，不新增学员登录体系。
- `Learner` 是正在学习免费课程，或拥有至少一门有效受限课程资格的 `User`，不是独立的 `student` 角色。
- 使用“课程访问资格（Course Access Grant）”，避免在 UI 和文档中使用“课程权限”“课程会员”“课程订阅”作为事实名称。
- 使用“提交（Submission）”表示一次不可覆盖的作业答案版本；使用“批改（Submission Review）”表示教师针对该版本产生的评分与反馈。

### 3.2 课程访问

| 课程类型          | 学习条件                                         | UI 状态                                        |
| ----------------- | ------------------------------------------------ | ---------------------------------------------- |
| `free`            | active Session；邮箱验证策略开启时还需已验证邮箱 | `可学习`                                       |
| `restricted`      | active Session + 有效 `course_access_grant`      | `已获得`、显示到期日                           |
| `restricted` 历史 | 资格已过期或撤销，但本人有历史进度               | `资格已结束`；可读历史进度，不能读取新课程内容 |
| 未发布/已删除     | 任何情况                                         | 不出现在列表；直接访问按 API 错误态处理        |

访问资格按半开区间 `[startsAt, expiresAt)` 判定。日期在 UI 中按中国时区显示，API 的 ISO UTC 值不能直接原样展示给用户。

### 3.3 进度

- 进度归属到当前用户和具体小节，不能读取或修改他人的进度。
- `completed=true` 是单向事实，普通播放上报不能把已完成改回未完成。
- `positionSeconds` 只能是非负整数；已知媒体时长时不能超过 `durationSeconds`。
- 播放位置使用防抖写入；切换路由、暂停、离开页面时进行一次最佳努力 flush。
- “完成小节”使用显式按钮。播放到 90% 时可以提示用户完成，但不自动写入完成状态。
- 课程完成度按小节计算：`已完成小节 / 总小节`。如果要显示“完成章节”，必须明确章节完成规则，不能直接把小节数标成章节数。

### 3.4 提交与批改

- 一个作业可以有多次提交；每次提交只新增版本，不覆盖历史版本。
- 提交正文使用服务端清洗后的 `contentHtml`；前端不得把未清洗的任意 HTML 直接当可信模板渲染。
- 单次最多 5 个附件，附件总大小不超过 200 MB，附件 ID 不得重复。该限制必须由 `createSubmission` 在同一数据库事务内、完成资产所有权和 ready 状态查询后强制校验；超限或重复统一返回 `400 SUBMISSION_ATTACHMENT_INVALID`，并用稳定中文 message 区分数量、总大小和重复 ID。前端校验只用于即时反馈，不是安全边界。
- 单文件 50 MB、每名用户最多 10 个未绑定附件和未绑定附件总计 500 MB 是上传阶段限制，不能替代单次提交的 5 个/200 MB 限制。
- 受限课程资格失效后不能新建提交，但如果本人有历史提交，可以继续查看提交、附件和历史批改。
- 免费课程可以提交，但 V1 不允许人工批改；UI 不显示“等待导师批改”的虚假状态。

## 4. 信息架构与路由

### 4.1 路由表

| 路由                                         | 页面                                   | 登录 | 优先级                       |
| -------------------------------------------- | -------------------------------------- | ---- | ---------------------------- |
| `/academy`                                   | 官网公开学院介绍                       | 否   | 现有                         |
| `/learn`                                     | 学习首页、我的课程和可学习课程         | 是   | P0                           |
| `/learn/courses/$courseId`                   | 课程详情、目录和进度                   | 是   | P0                           |
| `/learn/courses/$courseId/lessons/$lessonId` | 视频/文本小节、前后导航和完成状态      | 是   | P0                           |
| `/settings/profile`                          | 账户资料、邮箱变更和账户设置           | 是   | P0，复用现有设置壳           |
| `/learn/access`                              | 本人课程访问资格历史                   | 是   | P1                           |
| `/learn/assignments/$assignmentId`           | 作业要求、提交表单、提交历史和批改反馈 | 是   | P1；也可以作为小节页内嵌面板 |
| `/learn/orders`                              | 学员订单历史                           | 是   | 暂不实现                     |

`/learn` 页面使用独立的学员壳，不复用 `/admin` 的 Sidebar 和管理权限菜单。账户菜单可以链接到共享的 `/settings/profile`，避免复制一份资料编辑逻辑。

### 4.2 未登录行为

访问任何 `/learn/*`：

1. 通过当前 Session 检查登录。
2. 未登录跳转 `/sign-in?callbackUrl=<encoded>`；`callbackUrl` 固定为编码后的完整站内相对路径（`pathname + search + hash`），必须以 `/` 开头且不能是 `//` 或认证页。
3. 登录成功后返回原课程或小节 URL。
4. 不把 `courseId`、`lessonId` 或播放 token 放入可长期保存的客户端状态。

## 5. 页面规格

### 5.1 学习首页 `/learn`

#### 页面目的

登录后第一屏回答两个问题：我有哪些课、哪些课程需要获得资格。

#### 页面结构

1. 顶部导航
   - 星枢 AI 学院品牌标识。
   - “我的学习”当前态。
   - “全部课程”回到课程列表区。
   - 账户菜单：个人资料、课程资格（P1）、退出登录。
2. 我的课程
   - 来源：`GET /api/me/courses`。
   - 展示免费课程、有效受限课程和 `historical` 课程。
   - 支持分页；空状态提供回到公开学院或联系咨询的入口。
3. 课程卡
   - 封面或稳定的默认占位图。
   - 分类、标题、公开简介、访问类型、访问状态。
   - `free` 显示“免费学习”；有效受限课程显示“已获得”；历史课程显示“资格已结束”。
   - P0 不显示课程卡进度或“继续学习”；CTA 统一按访问状态显示“开始学习”“进入课程”或“查看历史”。
4. 公开课程/发现区
   - P1 可读取 `GET /api/public/courses` 展示尚未获得的受限课程。
   - 受限课程 CTA 为“查看课程详情/联系购买”，不在本期直接发起支付。

#### 数据与交互

- 使用 `useQuery` + `apiGet`，不在组件中直接调用 `fetch`。
- 列表刷新保留上一页内容，并显示局部刷新状态。
- 课程卡点击进入课程详情；历史课程点击进入资格失效说明或历史进度页，不能直接调用受保护的课程内容接口。
- 课程数量为 0 时，说明原因并提供公开学院入口；不显示空的统计卡片。
- P0 整体不渲染“继续学习”和全局学习统计，不得通过逐课程进度请求做客户端 N+1 聚合。

#### 全局统计决策

现有 `/api/me/courses` 不返回进度摘要，`/api/me/courses/:courseId/progress` 只返回已经产生过进度的小节。P0 不做客户端 N+1 聚合，也不改写已冻结的列表字段，因此不显示“继续学习”和全局统计。

P1 如需恢复这两个区域，必须先实现独立只读聚合接口：

```text
GET /api/me/learning-overview
```

响应字段冻结为：

```json
{
  "recentActivity": {
    "courseId": "course-id",
    "lessonId": "lesson-id",
    "positionSeconds": 120,
    "completed": false,
    "lastActivityAt": "2026-07-21T12:00:00.000Z"
  },
  "stats": {
    "courseCount": 2,
    "inProgressCount": 1,
    "completedLessonCount": 3,
    "totalLessonCount": 15
  }
}
```

`recentActivity` 在没有历史进度时为 `null`。`courseCount` 只统计当前 `available` 课程；`historical` 不进入当前课程和总小节统计，但其历史完成记录仍保留在课程历史页。

### 5.2 课程详情 `/learn/courses/$courseId`

#### 页面目的

让学员知道课程学什么、学到哪里、下一步应进入哪个小节。

#### 页面结构

1. 课程头部
   - 标题、分类、公开简介、封面。
   - `free/restricted` 标签。
   - restricted 课程显示当前有效资格到期日；资格数据来自带 `courseId` 筛选的 `/api/me/course-access-grants`，不从课程标题或前端常量推断。
   - 进度：`已完成小节 / 总小节`，以及可访问的小节百分比。
2. 章节目录
   - 按 `chapter.sortOrder` 展示章节。
   - 每章可折叠；默认展开当前小节所在章节。
   - 每个小节显示顺序号、标题、必修标记、完成态、进行中态和是否有关联作业。
   - 小节点击进入学习页；如果已有播放位置，按钮文案为“继续学习”。
3. 目录状态
   - `completed`：完成图标和可访问。
   - `in-progress`：显示上次播放位置。
   - `not-started`：可学习。
   - `locked`：只有产品明确冻结顺序解锁规则后才使用；当前后端没有按日期或前置课解锁契约，不得自行加锁。
4. 失效资格状态
   - `historical` 课程不读取 `/api/me/courses/:courseId` 的受保护内容。
   - 使用课程公开目录和本人历史进度展示“资格已结束”；隐藏视频、作业新建和继续学习 CTA。
   - 提供联系管理员/购买咨询入口，不能将历史页伪装成可播放状态。

#### 数据请求

- 正常可学习：并行读取课程结构和课程进度。
- 课程结构：`GET /api/me/courses/:courseId`。
- 进度：`GET /api/me/courses/:courseId/progress?page=1&pageSize=100`。
- 课程资格：`GET /api/me/course-access-grants?courseId=<encoded>&page=1&pageSize=100`。后端必须同时按当前 `userId` 和白名单 `courseId` 过滤；前端按 `total` 读取该课程的全部分页。
- restricted 课程的展示到期日取该课程全部未撤销且 `expiresAt > now` 资格中的最大 `expiresAt`。该值只用于展示，真正的内容访问仍由每个受保护 API 实时鉴权。

### 5.3 小节学习页 `/learn/courses/$courseId/lessons/$lessonId`

#### 页面目的

完成一次具体的观看/阅读任务，并让学员能低成本继续下一节。

#### 桌面布局

- 左侧：课程章节目录，当前小节高亮。
- 右侧：面包屑、媒体/内容区、标题、说明、作业区和前后导航。
- 目录宽度固定在可扫描范围，不因长标题把内容区挤到不可用。

#### 移动布局

- 顶部只保留返回课程、课程标题和“目录”图标按钮。
- 目录以抽屉或弹层打开，打开后可见焦点和 `aria-expanded` 状态完整。
- 视频、正文、作业、导航按单列排列；长标题自然换行。

#### 内容区

1. 小节数据
   - `GET /api/me/lessons/:lessonId`。
   - 显示标题、说明、必修状态。
   - `assignment` 不为空时显示作业要求；没有作业时不显示空作业卡。
2. 视频
   - 存在 `videoAssetId` 时调用 `POST /api/me/lessons/:lessonId/playback-token`。
   - 用响应中的 `manifestUrl` 按下方冻结的 HLS 生命周期初始化播放器。
   - token 只保存在内存中，默认 10 分钟有效；不写 localStorage、不放日志、不作为登录 Bearer token。
   - 播放器显示加载、暂停、缓冲、播放失败和重新授权状态。
3. 文本小节
   - `videoAssetId` 为空时仍可学习，展示 `description` 或服务端提供的正文内容。
   - 不因没有视频而显示“媒体未找到”。
4. 完成与导航
   - 主按钮：“标记为已完成”；成功后显示完成时间并刷新课程进度。
   - 上一节/下一节按章节和小节排序计算；首尾禁用。
   - 进度写入失败不阻塞本地播放，但必须显示未同步提示和重试入口。

#### 播放进度写入

- 播放中每 10-15 秒防抖写一次 `positionSeconds`，暂停和离开页面各写一次。
- 多次请求失败时采用最后一次位置，不在客户端回退已完成状态。
- 只发送整数秒；发送前将位置裁剪到媒体已知时长内。
- 路由切换后用 Query invalidation 刷新课程详情和进度，不把服务端响应硬编码到多个组件。

#### HLS 播放器契约

- 前端新增并固定使用 `hls.js`；不手写 HLS 解析器。
- Safari 或其他原生支持 HLS 的浏览器：当 `video.canPlayType('application/vnd.apple.mpegurl')` 非空时，直接把 `manifestUrl` 赋给 `<video src>`。
- 其他浏览器：仅当 `Hls.isSupported()` 时创建一个 `Hls` 实例，执行 `loadSource(manifestUrl)` 和 `attachMedia(video)`。
- 切换小节、`manifestUrl` 变化或组件卸载时，先 flush 最后播放位置，再调用 `hls.destroy()`（原生模式则暂停视频、移除 `src` 并执行 `load()`），清除事件监听和内存中的 token。
- manifest 请求因 HTTP `400 PLAYBACK_TOKEN_INVALID`、token 过期或 HTTP `403` 失败时，只允许为当前小节重新申请一次 playback token，并用新 URL 重建播放源；第二次失败进入可见错误态，不得循环续期。
- 浏览器不支持原生 HLS 且 `Hls.isSupported()` 为 false 时，显示“不支持当前视频格式”，仍保留小节正文、作业和完成入口。

### 5.4 作业区与作业页 P1

小节关联 `assignment` 时，在小节页下方显示可折叠作业区；需要深链接、较长正文或历史版本较多时使用 `/learn/assignments/$assignmentId`。

#### 作业要求

- 作业名称、`contentHtml`/`contentText`、提交截止说明（如果后端未来提供）。
- 必交与选做状态来自小节 `isRequired`，不能由作业名称猜测。

#### 提交表单

- 正文编辑器，提交前显示字数和必填校验。
- 附件选择器只接受后端允许的 JPEG、PNG、GIF、WebP、PDF；显示上传中、成功、失败和移除状态。
- 上传使用 `POST /api/me/attachments`、`multipart/form-data`、`Idempotency-Key`。
- 提交使用 `POST /api/me/assignments/:assignmentId/submissions`，正文和附件 ID 在同一请求提交。
- 成功后清空编辑器但保留只读的本次提交摘要；失败保留用户输入和附件状态。

#### 历史提交与批改

- 使用 `GET /api/me/assignments/:assignmentId/submissions` 分页读取当前用户的所有提交版本。
- 每个版本显示 attempt No、提交时间、正文摘要、附件和最新有效批改。
- 提交列表现有 `latestReview` 只用于突出最新有效批改。展开完整历史时调用 `GET /api/me/submissions/:submissionId/reviews?page=1&pageSize=20`。
- 学员批改历史响应使用通用分页 envelope，元素固定为 `id, submissionId, reviewerId, reviewerName, grade, feedback, createdAt, invalidatedAt`，按 `createdAt DESC, id DESC` 排序。接口只允许提交所有者读取；restricted 资格失效后沿用“本人有历史提交即可读”的规则，不允许借此读取他人提交。
- 批改是追加历史，不能只显示一个可被覆盖的“当前评分”；默认突出 `latestReview`，展开列表同时标明已失效的历史批改。
- 附件下载先调用 `/api/me/submission-attachments/:attachmentId/download-token`，只使用短时下载地址。
- 资格失效后允许查看历史提交和批改，但禁用新提交按钮并说明原因。

### 5.5 账户菜单与资料

账户菜单最少包含：

- 个人资料：跳转共享 `/settings/profile`。
- 退出登录：调用现有 better-auth 退出流程，成功后回到官网或公开学院页。
- 课程资格：P1 跳转 `/learn/access`。

参考站的个人中心有姓名、邮箱、手机号和修改密码，但本仓库冻结的 `/api/me/profile` 当前只允许修改 `name`；邮箱变更需要独立的 `newEmail + currentPassword` 流程，手机号没有 schema/API。P0 不显示一个无法保存的手机号输入框，也不把邮箱当作可直接 PATCH 的字段。

### 5.6 课程资格 `/learn/access` P1

读取 `GET /api/me/course-access-grants`，按课程聚合显示：

- 课程名称（需要课程摘要映射或 API 增加展示字段）。
- 来源：人工赠送、课程订单、延期补偿。
- 生效时间、到期时间、撤销状态和原因。
- 当前有效/已过期/已撤销。

此页只读。学员不能自行延长、撤销或确认订单。

### 5.7 订单

当前后端只提供管理端课程订单接口，没有学员的订单读取接口；通用 SaaS 订单也不属于本产品范围。因此 P0/P1 不实现 `/learn/orders`。

如果未来需要订单页，先冻结：

- 学员可读的订单字段和脱敏规则。
- `pending/paid/cancelled/refunded` 的展示语义。
- 一个用户一门课一张线下课程订单的业务边界。

在此之前，账号菜单不显示“我的订单”，或者显示明确的“课程资格记录”，不要保留一个点击无反应的菜单项。

## 6. API 对接清单

| UI 能力      | API                                                                | 状态                                         | 前端约束                                         |
| ------------ | ------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------ |
| 课程列表     | `GET /api/me/courses`                                              | VERIFIED                                     | 分页、只读本人可见课程                           |
| 课程结构     | `GET /api/me/courses/:courseId`                                    | VERIFIED                                     | 只读当前可学习内容                               |
| 小节内容     | `GET /api/me/lessons/:lessonId`                                    | VERIFIED                                     | 不返回永久媒体 URL                               |
| 课程进度     | `GET /api/me/courses/:courseId/progress`                           | VERIFIED                                     | 只包含已产生进度的小节                           |
| 小节进度     | `PUT /api/me/lessons/:lessonId/progress`                           | VERIFIED                                     | 同源 Origin，单向完成                            |
| 播放授权     | `POST /api/me/lessons/:lessonId/playback-token`                    | FROZEN / IMPLEMENTED                         | token 仅内存，10 分钟                            |
| HLS manifest | `GET /api/me/playback/:playbackToken/manifest.m3u8`                | FROZEN / IMPLEMENTED                         | token 路径例外、访问日志必须脱敏                 |
| 作业提交历史 | `GET /api/me/assignments/:assignmentId/submissions`                | VERIFIED                                     | 分页，只含 `latestReview`                        |
| 学员批改历史 | `GET /api/me/submissions/:submissionId/reviews`                    | REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER | 本人只读，支持历史资格读取                       |
| 新建提交     | `POST /api/me/assignments/:assignmentId/submissions`               | REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER | 缺少重复 ID、5 个/200 MB 及 pending 清除事务校验 |
| 附件上传     | `POST /api/me/attachments`                                         | FROZEN / IMPLEMENTED                         | 单文件 50 MB、幂等 key                           |
| 附件下载授权 | `POST /api/me/submission-attachments/:attachmentId/download-token` | FROZEN / IMPLEMENTED                         | 只允许本人历史提交附件                           |
| 资格历史     | `GET /api/me/course-access-grants?courseId=`                       | REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER | 当前用户 + 课程筛选、分页                        |
| 资料         | `GET/PATCH /api/me/profile`                                        | FROZEN / IMPLEMENTED                         | 当前只写 `name`                                  |
| 邮箱变更     | `POST /api/me/email-change`                                        | FROZEN / IMPLEMENTED                         | current password + 邮件验证                      |
| 公开课程发现 | `GET /api/public/courses`、`GET /api/public/courses/:courseId`     | VERIFIED                                     | 只读已发布公开摘要                               |

### 6.1 不应新增的接口

- 不新增 `/api/public/media-assets/:assetId` 让前端枚举媒体。
- 不新增返回 R2 Key、永久视频地址或 HLS 地址的课程接口。
- 不新增第二套 `/api/student/*` 或 Bearer 登录接口。
- 不用 `/api/admin/*` 给学员读取课程、提交或资格。

### 6.2 已冻结但尚未实现的契约

- `GET /api/me/course-access-grants?courseId=<courseId>`：`courseId` 是可选白名单筛选；服务端始终附加当前 Session 的 `userId` 条件，不能读取他人资格。
- `GET /api/me/submissions/:submissionId/reviews`：分页读取当前用户本人提交的全部批改历史，字段和历史资格规则见 5.4。
- `POST /api/me/assignments/:assignmentId/submissions`：保留现有请求体，服务端补齐重复附件、最多 5 个和总计 200 MB 的事务内校验，统一使用 `SUBMISSION_ATTACHMENT_INVALID`。

以上三项状态均为 `REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER`。必须同步更新 `docs/backend/API.md`、HTTP 状态映射和 backend contract tests；完成后才能把对应 Slice 标记为可实施。

### 6.3 需要产品批准后才可新增的接口

- `GET /api/me/learning-overview`：P1 的继续学习和全局统计；字段已在 5.1 冻结，但不阻塞 P0。
- `GET /api/me/course-orders`：学员订单历史。
- 课程封面公开 URL 的正式解析方式；不能由前端拼接对象 Key。

## 7. 状态、错误与可访问性

### 7.1 通用状态

每个页面和每个局部数据区都需要独立处理：

- 首次加载：骨架屏，保留页面布局。
- 刷新：保留旧数据并显示“正在刷新”。
- 空列表：说明无数据原因并提供下一步入口。
- 网络失败：显示中文错误、重试按钮，保留已填表单。
- `401`：跳转 `/sign-in?callbackUrl=<encoded>` 并保留完整站内相对路径。
- `403 COURSE_ACCESS_REQUIRED`：显示课程资格失效/未获得，不伪装成 404。
- `404 NOT_FOUND`：显示资源不存在，并提供返回课程列表。
- `409 COURSE_NOT_PUBLISHED`：显示课程暂不可学习，不展示草稿内容。
- `409 MEDIA_NOT_READY`：显示视频准备中或联系管理员，不暴露内部资产信息。
- `400 PROGRESS_INVALID`：丢弃非法位置并重新读取服务端进度。
- 上传失败：显示具体允许格式/大小边界，允许重试。

### 7.2 媒体失败

- 视频 poster 或播放加载失败时仍显示小节标题、说明和完成入口。
- manifest 因 `400 PLAYBACK_TOKEN_INVALID`、token 过期或 HTTP `403` 失败时只重新申请一次；连续失败进入可见错误态，不循环请求。
- 不在页面路由、query、hash、analytics、错误上报、应用日志或审计日志中输出 playback token、R2 Key 或完整 manifest URL。
- `/api/me/playback/:playbackToken/manifest.m3u8` 的路径参数是协议要求的唯一 token URL 例外；浏览器 Network 中可见属于已接受边界。
- Web 服务、反向代理和 CDN 的 access log 必须把该路径规范化为 `/api/me/playback/[REDACTED]/manifest.m3u8`，不得记录原始 token 路径。

### 7.3 交互与无障碍

- 使用语义化 `main/nav/section/article`、唯一页面标题和可访问的章节树。
- 所有图标按钮提供 tooltip 和 `aria-label`；目录抽屉提供 `aria-expanded`、可见焦点和 Esc 关闭。
- 视频控件支持键盘，完成按钮不是仅靠颜色表达状态。
- 进度条同时提供可读文本，例如“已完成 3 个小节，共 15 个”。
- 长中文标题、错误码、状态标签在移动端换行，不撑破容器。
- 尊重 `prefers-reduced-motion`；不使用持续装饰动画干扰视频学习。

## 8. 安全与数据边界

- 所有 `/learn` 数据请求走 Cookie Session 和 `@/lib/api-client`。
- 组件不导入 `@/modules/*`、`@/core/db` 或其他服务端模块。
- 所有写请求由服务端校验同源 Origin；前端不能绕过服务端权限判断。
- playback token 只绑定当前用户、具体小节和媒体资产；不进入 localStorage、页面路由、query、hash、analytics、错误上报、应用日志或审计日志。
- manifest 路径中的 token 是唯一 URL 例外，必须执行 7.2 的 access log 脱敏；该例外不允许扩展到页面 URL、永久媒体 URL 或通用下载地址。
- 生产 access log 脱敏当前为 `REQUIRED / NOT IMPLEMENTED / RELEASE BLOCKER`；静态契约或本地浏览器验证不能替代 Web、反向代理和 CDN 的部署级证据。
- 作业正文只能使用服务端清洗后的 HTML；附件只通过授权下载。
- 资格过期或撤销后，前端必须停止申请新 playback token 和新提交，不依赖 UI 隐藏作为安全措施。
- 账户资料页不显示密码、Session、内部角色、IP、UTM 或权限码。

## 9. 实施拆分

### Slice 1：学习壳和课程目录

- 新增 `/learn` layout、header、account menu。
- 接入课程列表、`callbackUrl` 登录跳转、加载/错误/空状态。
- 新增课程详情目录、分类和访问状态。
- P0 整体隐藏“继续学习”和没有聚合 API 支撑的学习统计。
- 后端先完成 `courseId` 资格筛选后，再验收 restricted 课程到期日。

### Slice 2：小节学习和进度

- 新增小节路由、目录抽屉、视频/文本内容。
- 新增 `hls.js`，按 Safari 原生 HLS + 其他浏览器 `hls.js` 的冻结生命周期接入 playback token、位置防抖、完成按钮和前后导航。
- 服务端先完成 manifest token 的 access log 脱敏，再进入生产验收。
- 覆盖免费、有效 restricted、过期 historical、媒体未准备好四类状态。

### Slice 3：作业闭环

- 新增作业区/作业页、富文本或文本编辑器、附件上传。
- 接入提交版本、历史附件、最新批改和历史批改。
- 后端先完成事务内附件限制和学员批改历史接口；两项均为 Slice 3 阻断项。
- 覆盖免费课程不可人工批改、restricted 资格失效只读历史的状态。

### Slice 4：账户与资格

- 复用并修正 `/settings/profile` 的 `/api/me/profile` 对接。
- 添加邮箱变更的明确 pending/邮件验证状态。
- 新增 `/learn/access` 只读资格历史。
- 暂不添加订单页、手机字段和自助资格操作。

### Slice 5：真实内容补齐

- 修正课程节数/章节数和简介数据。
- 为项目实战、学习社群提供真实链接或冻结为 P2。
- 若需要首页统计，先冻结聚合 API，再实现统计区。

## 10. 验收标准

### 功能

- 未登录访问 `/learn` 会进入 `/sign-in?callbackUrl=<encoded>`，登录后返回原完整站内相对路径。
- P0 学习首页不显示“继续学习”、全局统计或课程卡进度，也不产生逐课程进度 N+1 请求。
- 已验证用户可看到免费课程；无有效资格的用户看不到 restricted 课程的受保护内容。
- `courseId` 资格筛选完成后，有效 restricted 课程显示完整资格链的到期日，并可打开课程目录和小节。
- 失效资格课程不会获得新视频授权或新提交权限，但有历史记录时可查看历史进度/提交/批改。
- 视频播放位置能够恢复；完成状态不会被后续普通进度上报回退。
- Safari 使用原生 HLS，其他支持 MSE 的浏览器使用 `hls.js`；切换小节会销毁旧实例，manifest `403` 最多续期一次。
- 有作业的小节能够提交正文和附件；服务端在事务内拒绝重复附件、超过 5 个或总计超过 200 MB 的提交。
- 学员可以查看自己的所有提交版本、`latestReview` 和分页批改历史，不能读取他人的批改。
- restricted 提交资格失效后不能新增；历史提交和反馈仍可读。
- 个人资料只能保存后端支持的字段；邮箱变更走独立验证流程。

### 数据与安全

- 页面不生成或拼接永久媒体 URL、R2 Key、Bearer token。
- manifest URL 是 playback token 出现在 URL 中的唯一例外；页面 URL、遥测和日志中不得出现 token，access log 必须脱敏。
- API 错误状态按 `401/403/404/409` 区分，不把无权限显示为空数据。
- 课程数量、章节数量、小节数量来自 API，不出现参考站那样的硬编码矛盾。
- 所有写操作成功后刷新相关 Query，失败保留用户输入。

### 质量

- 桌面和移动端均可完成“课程 -> 小节 -> 播放 -> 完成 -> 下一节”。
- 键盘可以打开目录、切换小节、提交作业和关闭弹层。
- 为 API adapter、访问状态、进度合并、上传失败和页面主要空/错状态补充测试。
- 完成页面实现后运行项目要求的 `pnpm build`，并运行相关 backend contract tests。

## 11. 待确认问题

1. 学院最终是否迁入当前主应用，还是继续由 `academy.staraigc.cn` 独立部署？本规格默认先在当前仓库补 `/learn`，官网 `/academy` 保持外链，待切换时再处理入口。
2. 课程小节是否允许按日期、章节或前置完成状态解锁？当前后端没有该规则，P0 默认所有有资格的小节可访问。
3. 课程“节数”和“章节数”在产品上分别代表什么？需统一管理员录入和学员展示字段。
4. 受限课程购买是否继续由线下订单和人工确认处理？本仓库当前没有学员在线支付与订单读取契约。
5. “项目实战”和“学习社群”的真实承载系统、入口 URL、可见条件和运营负责人是什么？
6. 课程简介、封面和视频内容的最终数据是否已经准备好？当前参考站有空简介和目录/节数不一致。
7. 是否需要手机号字段？若需要，必须先新增 schema、资料 API、验证和隐私规则，前端不能先画一个不可保存的输入框。
