# 教师课程作业闭环：长程实施 Prompt

你在以下仓库工作：

```text
/Users/macbookpro/Documents/星枢AI/shipany-tanstack
```

你的目标是持续推进教师端“课程内创建、维护、发布和批改作业”的完整实现。冻结产品规格位于：

```text
/Users/macbookpro/Documents/星枢AI/shipany-tanstack/docs/specs/teacher-assignment-workflow.md
```

该规格是本任务的产品语义权威。先完整阅读仓库 `AGENTS.md`、`/Users/macbookpro/.codex/RTK.md`、冻结规格、现有后端文档和相关代码，再制定实施计划。不要停在分析或计划；在边界允许的范围内持续完成实现、迁移、测试、文档同步和验证。

## 不可违反的边界

1. 这是教师路径任务。禁止修改：

   ```text
   src/components/learner/**
   src/routes/learn/**
   src/routes/api/me/**
   登录跳转、学习播放和学员页面
   ```

2. 当前工作区可能有另一个 Agent 正在修改学员路径及媒体/Docker 文件。先运行 `rtk git status --short`，识别并保留所有既有改动；不得回滚、覆盖、格式化或顺手修复不属于本任务的文件。
3. 不得把全局 Assignment 模型继续包装成新 UI。目标必须是 Course 归属、Lesson M:N Assignment 和对象级课程权限。
4. PostgreSQL 是目标数据库；作业正文和批改反馈使用受限 Tiptap JSONB。正常读写不得引入 HTML/Markdown 双真源。
5. 图片和视频都作为 Assignment Version 附件，不进入正文 JSON。附件只保存媒体资产 ID，禁止永久 URL、Base64、外链媒体和 iframe。
6. 保持 KISS/YAGNI。禁止新增工作流引擎、事件总线、grading queue 表、submission status 表或为未来需求预留的空抽象。
7. 不连接生产数据库，不修改生产配置，不提交 `.env` 或密钥，不执行破坏性 Git 命令，不自行 commit/push。

## 并行开发与兼容策略

学员 Agent 正在独立推进学员路径。你负责数据库目标模型、迁移、课程/作业服务、`/api/admin/**`、教师管理 UI、教师批改 UI 和相应测试；你不负责学员 renderer 或 `/api/me/**`。

采用 expand-and-contract：

1. 先新增表、索引和可空兼容字段。
2. 从现有 `lesson.assignment_id -> chapter.course_id` 回填 Course 和 Lesson 关联。
3. 为旧 Assignment 建立 Version 1；为旧 Review 建立 JSON feedback。
4. 对孤立 Assignment、跨课程异常或无法安全回填的数据 fail closed，输出脱敏报告，不猜归属、不删除数据。
5. 在学员 Agent 完成新契约前，不删除旧 `lesson.assignment_id`、旧 Assignment 内容字段或旧 Review feedback 字段。
6. 不允许长期双真源。将兼容桥明确标记为迁移阶段，并输出给学员 Agent 的 contract handoff。

需要交接给学员 Agent 的冻结契约：

```text
lesson.assignments[]
assignmentVersionId
contentDoc
assignment attachments
feedbackDoc
ASSIGNMENT_VERSION_CHANGED
```

## 实施顺序

按风险从低到高推进，每一步完成相关测试后再进入下一步：

1. **基线与冲突审计**
   - 阅读当前 schema、migration 机制、course content service、media service、admin course page、grading page 和契约测试。
   - 确认学员 Agent 已修改文件，建立严格文件所有权清单。

2. **数据库 expand migration**
   - 实现 `assignment_version`、`lesson_assignment`、`assignment_version_attachment`。
   - 扩展 Assignment、Submission 和 Submission Review 所需字段。
   - 添加唯一约束、排序索引、外键和必要 check。
   - 编写可验证、可回滚的 backfill；先保留旧字段。

3. **领域服务与策略**
   - 实现 Course-scoped Assignment 查询、创建、编辑版本、发布、恢复、软删除。
   - 实现 Lesson 多对多整体替换和排序；事务内禁止跨课程绑定。
   - 实现 Tiptap JSON node/mark、大小、深度、HTTPS 链接校验。
   - 实现 Version 附件同步、媒体 `ready` 校验、权限和删除保护。
   - 使用 optimistic concurrency，禁止 last-write-wins 静默覆盖。

4. **管理 API**
   - 按冻结规格补齐 `/api/admin/**`。
   - 所有读写从 Assignment/Lesson/Submission 反查 Course 并执行 `course_teacher` 对象权限。
   - 使用项目现有响应 envelope、安全 Origin、错误映射和审计范式，不创造第二套封装。

5. **教师创建与维护 UI**
   - 在课程详情提供课程作业列表、未关联筛选、创建、编辑、版本、附件和发布状态。
   - 小节使用本课程 Assignment 多选和排序，不调用无范围全局列表。
   - 使用 HTML-free Tiptap JSON 编辑器；图片/视频在独立附件区处理。
   - 覆盖 loading、empty、401、403、404、409、retry、processing 和失败保留表单状态。

6. **教师批改 UI 与 Review**
   - 保留 Submission 不可变和 Review append-only。
   - 把反馈输入改为受限 Tiptap JSON；实现 Review 撤回和管理端历史标识。
   - 待批改、已批改、迟交、已替代状态通过查询推导，不建状态表。

7. **文档和交接**
   - 行为和接口稳定后，同步 `docs/backend/API.md`、`DATA_MODEL.md`、`SECURITY.md`、Dashboard 阻塞清单及必要 ADR。
   - 不覆盖这些文件里其他 Agent 的改动；先读 diff，再做最小合并。
   - 输出 learner contract handoff，明确尚未由本任务修改的学员文件和集成阻塞。

## 测试要求

使用仓库现有测试风格，至少覆盖：

- Course 归属和 Teacher/Admin 对象权限。
- Lesson M:N Assignment、排序、重复绑定和跨课程拒绝。
- JSONB 正文/反馈校验及危险节点、链接、大小、深度拒绝。
- 图片/视频附件类型、`ready`、权限、历史引用和删除保护。
- Version 创建、current/published 指针、恢复和并发 `409`。
- 发布前正文、Lesson、附件校验。
- 截止、迟交、最大次数和成功提交计数的服务层契约；不要修改 `/api/me/**` 来完成测试。
- Review 富文本、追加、撤回、当前结果回退和权限。
- 管理端表单、错误态、重试和输入保留。
- 迁移 backfill 数量核对、幂等/回滚边界和旧字段保留。

每个阶段运行最小相关测试；阶段完成后运行完整 backend/admin contract suite、类型检查和构建。所有命令遵循 `rtk` 前缀。不要声称通过未实际运行的检查。

## 完成输出

最终只报告：

- 已完成的教师端能力。
- 数据库迁移和兼容状态。
- 实际运行的测试及结果。
- 仍需学员 Agent 完成的契约适配。
- 未完成阻塞及脱敏原因。
- 变更文件范围，确认学员目录和 `/api/me/**` 没有 diff。

不要自行扩展冻结规格。遇到规格与代码现实冲突时，先以代码证据说明冲突；能在边界内保持兼容就继续，必须改变产品语义时才停下来请求确认。
