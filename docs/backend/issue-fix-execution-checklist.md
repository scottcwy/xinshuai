# 生产问题修复 P4/P6 执行与核对清单

> 服务对象：`docs/specs/production-readiness-issue-fixes-v1.md` 的 P4（数据修复部分）与 P6（业务核对部分）。
>
> 盘点基准：代码 `dev`（`d518484`，含 P1 `860088e` 与 P3 `d518484`）；生产只读实测数据（2026-08-09）取自总 spec 的 P4/P6 现状描述。总 spec 见 `docs/specs/production-readiness-issue-fixes-v1.md`，本清单不复制其内容，只引用。
>
> 使用方式：本清单供审批发布窗口的整合会话直接使用。本清单不提供可复制执行的写命令；文档内所有命令（见 §1、§2.5、§3.3）均为只读，备份、管理端编辑、发布、回滚只以人工步骤描述，必须在审批后由授权人员执行。
>
> 红线：本文件所有命令均为只读（GET 或 `pg_restore --list` / `psql select`），不含 POST/PUT/PATCH/DELETE 或 `db:*` 写脚本；本批次不部署、不 push、不合并，产出仅为本文档。

## 1. 发布窗口与审批标记

| 项目              | 内容                                                                                                                             |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 发布窗口          | 由负责人公告并获审批；参照 `docs/backend/OPERATIONS_ACCEPTANCE.md` 部署黑盒门禁与 `docs/backend/DEPLOYMENT.md`「生产发布与回滚」 |
| P4 数据修复负责人 | \_\_\_\_                                                                                                                         |
| P6 业务核对负责人 | \_\_\_\_                                                                                                                         |
| 审批人            | \_\_\_\_                                                                                                                         |
| 执行时间（UTC+8） | \_\_\_\_                                                                                                                         |
| 生产基线 revision | \_\_\_\_（=`GET /health/version` 返回值，须与部署记录一致，P2 门禁）                                                             |
| 证据归档位置      | \_\_\_\_（备份文件名 + SHA-256、修改前快照、验证输出）                                                                           |

执行前只读基线（窗口开始，全部 GET）：

```bash
curl -fsS https://<production-host>/health/live
curl -fsS https://<production-host>/health/ready
curl -fsS https://<production-host>/health/version
```

通过条件：`live` 返回 `{"status":"ok"}`、`ready` 返回 `{"status":"ready"}`、`version` 的 `revision` 与部署记录一致；不一致则停止，先解决 P2 门禁。

## 2. P4 数据修复执行手册

### 2.1 修复目标与影响

`portfolio_case` 表字段 `overview / client / lead` 直接进入公开列表与详情响应，无内容版本机制（见 §2.4）。

| 字段       | 生产现值     | 目标值               | 公开消费点                                                                                                                                 | 现状影响                                                   |
| ---------- | ------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `overview` | `"11111111"` | 真实概述，或置空     | `GET /api/public/portfolio/:caseId` → `overview`；详情页 `src/blocks/staraigc/portfolio-page.tsx` 条件渲染（`item.overview ? ... : null`） | 占位串直接渲染到公网详情页；置空后现有代码即不渲染概述区块 |
| `client`   | `""`         | 真实客户名，或置空   | 详情页 meta 区 `src/blocks/staraigc/portfolio-page.tsx`（`['客户', item.client]` 无条件渲染 `<dd>`）                                       | 空字符串渲染空 `<dd>`；置空依赖 §2.4 的兜底代码已部署      |
| `lead`     | `"sseeaa"`   | 真实负责人，必须替换 | 详情页 meta 区同上；admin 列表已有 `item.lead \|\| '—'` 兜底（`src/routes/admin/cases.tsx`）                                               | 疑似测试账号/占位人名直接上公网                            |

### 2.2 修改前证据（只读）

1. 确认生产案例唯一且 active：`GET /api/public/portfolio`（分页响应，记录 `total` 与 `items[].id`）。
2. 取得 `caseId` 与完整字段：`GET /api/admin/portfolio/:caseId`（需 `site-content.read` 会话）→ 将响应保存为「修改前快照」（含 `overview/client/lead`），归档到 §1 证据位置。
3. 确认公开详情现状：`GET /api/public/portfolio/:caseId`（注意缓存，见 §2.5）。

### 2.3 执行步骤（人工，写操作，仅窗口内）

1. **备份（写操作，先于一切编辑）**：按 `docs/backend/DEPLOYMENT.md`「备份与恢复」执行 `pnpm backup:postgres`（`pg_dump --format=custom` → `R2_BACKUP_BUCKET/postgres/`，脚本内置 `pg_restore --list` 校验）；记录备份文件名与 SHA-256。备份校验通过前不得进入第 2 步。
2. **管理端编辑（不直连数据库）**：登录管理端 → 案例管理 → 编辑目标案例：
   - `overview`：替换为业务提供的真实概述（≤5000 字符，无 HTML/控制字符）；无法提供真实值时置空保存（仅当 §2.4 兜底代码已部署时安全）。
   - `client`：填真实客户名；无法确认时置空（同上，依赖兜底代码）。
   - `lead`：**必须替换 `sseeaa`** 为真实负责人；无真实负责人时置空。
   - 保存（对应 `PATCH /api/admin/portfolio/:caseId`，携带全部内容字段；dev 已含 P1 修复，未提交字段保持不变）。
3. **即时公开确认**：案例按 `isActive` 即时公开，不进入草稿/发布流程；保存即影响公开响应，无需额外发布。
4. 执行 §2.5 验证，输出归档。

### 2.4 依赖与边界

- `portfolio_case` **不参与** `site-content` 草稿/版本/回滚生命周期（`docs/backend/API.md`「站点内容管理」明确案例等四类结构化资源不走版本）。因此不存在「回滚到上一发布版本」机制；P4 回滚 = 按修改前快照重新编辑，或从备份恢复（见 §2.6）。
- 总 spec §P4 的「先备份并走版本机制，可回滚到上一发布版本」与代码现实不符，建议修订（见 §4 第 1 条）。
- P4 质量门禁（`parsePortfolioCreate/Patch` 拒绝纯数字/占位符 overview；`client/lead` 空值在公开详情渲染 `—`）是**代码改动**，不在本数据修复清单范围。门禁未部署时：置空 `overview` 安全（现有条件渲染）；置空 `client/lead` 会渲染空 `<dd>`，应先由 PR 落地兜底代码。
- 编辑动作写审计 `portfolio.updated`，但 `before/after` 只记录 `isActive/sortOrder`，**不记录内容字段**（代码事实：`src/modules/portfolio/service.ts`）；内容回滚不能依赖审计 JSON。

### 2.5 验证命令（全部只读 GET）

| 目标                   | 命令                                                                                                                                                                              | 通过条件                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 公开列表无占位         | `curl -fsS 'https://<production-host>/api/public/portfolio?pageSize=50'`                                                                                                          | 无 `overview=="11111111"`、无 `lead=="sseeaa"`；`client` 为真实值或空（无占位串） |
| 公开详情               | `curl -fsS https://<production-host>/api/public/portfolio/<caseId>`                                                                                                               | 同上；`overview` 为真实文案或 `""`（视兜底代码版本）                              |
| 管理端权威值（无缓存） | `curl -fsS -b <session-cookie-file> https://<production-host>/api/admin/portfolio/<caseId>`                                                                                       | 与修改目标一致                                                                    |
| 审计留痕               | `curl -fsS -b <session-cookie-file> 'https://<production-host>/api/admin/audit-logs?action=portfolio.updated&resourceType=portfolio_case&resourceId=<caseId>&from=<窗口开始UTC>'` | 存在编辑审计，`actorId` 为执行人                                                  |

缓存说明：公开内容接口统一 `Cache-Control: public, max-age=30, stale-while-revalidate=120`，CDN 可能滞后最多约 120s；权威验证以管理端接口为准（登录接口不缓存）。admin 只读接口需要已登录会话 Cookie（登录本身是 POST，本清单不提供登录命令；请用浏览器登录后导出 Cookie 或等价注入）。

### 2.6 回滚方式（人工）

- **首选**：按 §2.2 修改前快照，在管理端重新编辑还原 `overview/client/lead`，保存后执行 §2.5 验证。
- **兜底**：快照不可用时，从 §2.3 备份恢复 `portfolio_case`。按 `DEPLOYMENT.md` 边界：先在隔离临时库执行 `ALLOW_RESTORE_CHECK=true pnpm backup:restore-check`（`pg_restore --exit-on-error` + `psql select 1`）演练，绝不原地覆盖生产库；生产恢复需另行审批并停止写入。
- 回滚完成标准：§2.5 全部通过，且公开数据与修改前快照一致。

## 3. P6 业务核对问卷

### 3.1 背景

- `site-config` 走 `site_content_document` 版本生命周期：草稿（`site-content.write`）→ 发布（`site-content.publish`）→ 回滚（当前密码）；公开接口只返回已发布版本，未发布返回 `404 NOT_FOUND`。
- 生产值（2026-08-09 只读实测）：`learningOnlineCount=0`、`learningActiveCount=0`、`contactPhone=null`、`address=null`、`inquiryServices=[{ id:"ai-workflow", label:"企业 AI 工作流", sortOrder:0 }]`。
- 公开响应 `GET /api/public/site-config` 仅做图片 ID → `{id,url}` 映射（`src/modules/site-content/public-policy.ts`），其余字段原样输出；响应缓存 `public, max-age=30, stale-while-revalidate=120`。

### 3.2 字段核对表

#### `learningOnlineCount = 0`

- 生产现值：`0`（schema 默认值 `0`，`src/modules/site-content/policy.ts`）。
- 代码/前端消费点：首页 `src/blocks/staraigc/landing.tsx` → `src/blocks/staraigc/learning-status.tsx`（`online <= 0` 时整块不渲染）。
- 0 时 UI 表现：首页「实时学习动态」区块整体隐藏 —— 0 是既定隐藏开关，无空数据展示。
- 需要业务回答的问题：是否有真实「当前在线人数」数据源与统计口径？是否希望公开展示该区块？
- 核对后动作：无数据源/不展示 → **保持 0**（无需改动）；有真实值 → 管理端回填并发布（草稿 → 发布）。

#### `learningActiveCount = 0`

- 生产现值：`0`。
- 代码/前端消费点：同上（`LearningStatusCard` 的 activeLearners；占比 `active/online`，`src/components/staraigc/learning-status-card.tsx`）。
- 0 时 UI 表现：仅在 `online>0` 时区块可见；`active=0` 时卡片显示 0、占比 0%。
- 需要业务回答的问题：是否有真实「正在学习人数」口径？`active` 是否应 ≤ `online`？
- 核对后动作：保持 0，或与 `learningOnlineCount` 一起回填并发布。

#### `contactPhone = null`

- 生产现值：`null`。
- 代码/前端消费点：页脚 `src/blocks/staraigc/conversion.tsx`（`{site.address || site.contactPhone}`）；无其它消费点。
- null 时 UI 表现：页脚「联系我们」下方空行（`address` 也为 null 时），无报错、无联系方式展示。
- 需要业务回答的问题：是否有对外服务电话？若有，号码与接听时间？
- 核对后动作：有 → 回填并发布；无 → **保持 null**（空段落属 UI 瑕疵，兜底代码另立 PR，不作为 P6 验收阻塞）。

#### `address = null`

- 生产现值：`null`（注意 `docs/backend/API.md` 固定 Schema 示例为 `"南京市"`，示例非生产现值）。
- 代码/前端消费点：页脚同上；联系页 `src/blocks/staraigc/contact-page.tsx` 信息卡 `<p>{siteConfig.data?.address}</p>` 与「南京总部」渠道 `<small>{siteConfig.data?.address}</small>`。
- null 时 UI 表现：联系页信息卡与「南京总部」卡片出现空段落/空 small（布局留白）；页脚空行。
- 需要业务回答的问题：真实办公地址是什么？是否公开？
- 核对后动作：有 → 回填并发布；无 → **保持 null**（三处空白位建议代码兜底，另立 PR）。

#### `inquiryServices` 仅 1 项（`ai-workflow`）

- 生产现值：`[{ id:"ai-workflow", label:"企业 AI 工作流", sortOrder:0 }]`（schema 约束 `1..20` 项）。
- 代码/前端消费点：联系表单下拉 `src/components/staraigc/contact-form.tsx`（按 `sortOrder` 排序）；服务端校验 `src/modules/inquiries/service.ts`（`service` 必须命中已发布 `inquiryServices[].id`）；管理端编辑 `src/routes/admin/-site-content-editor.tsx`（增删项，最少 1 项）。
- 1 项时 UI 表现：表单只有「企业 AI 工作流」一个选项，可正常提交；商务留言服务白名单仅 1 项，两侧自动一致。
- 需要业务回答的问题：当前业务是否只承接「企业 AI 工作流」咨询？是否需要补充「企业商业化影像 / 企业 AI 技能培训」等条目（与 home-content `businesses` 文案一致）？
- 核对后动作：确认仅 1 项 → **保持**；需补充 → 管理端添加条目并发布（同时更新表单与服务校验，无需代码改动）。

### 3.3 核对后动作汇总

| 字段                  | 核对结论（A=真实值回填 / B=确认为空壳保持 / C=待业务补充） | 动作                   | 是否需要代码改动      | 验证                          |
| --------------------- | ---------------------------------------------------------- | ---------------------- | --------------------- | ----------------------------- |
| `learningOnlineCount` | \_\_\_\_                                                   | 保持 0 / 回填并发布    | 否                    | `GET /api/public/site-config` |
| `learningActiveCount` | \_\_\_\_                                                   | 保持 0 / 回填并发布    | 否                    | `GET /api/public/site-config` |
| `contactPhone`        | \_\_\_\_                                                   | 保持 null / 回填并发布 | 否（兜底文案另立 PR） | `GET /api/public/site-config` |
| `address`             | \_\_\_\_                                                   | 保持 null / 回填并发布 | 否（兜底文案另立 PR） | `GET /api/public/site-config` |
| `inquiryServices`     | \_\_\_\_                                                   | 保持 1 项 / 增补并发布 | 否                    | `GET /api/public/site-config` |

执行方式（人工，写操作，仅窗口内）：管理端 → 站点配置 → 编辑字段 → 保存草稿 → 发布（`site-content.publish`，提交当前 `version`，冲突返回 `409 VERSION_CONFLICT`）；如需回滚，用版本历史 + 当前密码走管理端回滚。

验证命令（全部只读 GET）：

```bash
curl -fsS https://<production-host>/api/public/site-config
curl -fsS -b <session-cookie-file> https://<production-host>/api/admin/site-content/site-config
curl -fsS -b <session-cookie-file> https://<production-host>/api/admin/site-content/site-config/preview
curl -fsS -b <session-cookie-file> https://<production-host>/api/admin/site-content/site-config/versions
```

通过条件：公开响应目标字段与核对结论一致；admin `/versions` 出现新发布版本（含 `publishedBy/publishedAt`）；公开接口注意 30s 缓存与 120s SWR。

核对结论需业务负责人签字并归档到 §1 证据位置，再回填总 spec §P6 验收。

## 4. 总 spec 修订建议（交付整合会话）

1. **P4「先备份并走版本机制，可回滚到上一发布版本」与代码事实不符**：`portfolio_case` 不参与 `site-content` 版本生命周期（API.md 明确）。建议改为「先备份（`pnpm backup:postgres`）+ 管理端编辑 + 修改前快照留档；回滚 = 按快照重新编辑或备份恢复」。
2. **P4 验收应绑定质量门禁 PR**：「生产公开数据无占位文案」依赖 P4 代码门禁（纯数字 overview 拒绝 + `client/lead` 空值 `—` 兜底）先部署；否则置空 `client/lead` 会渲染空 `<dd>`，只有置空 `overview` 是安全的。
3. **P6 现状与 API.md 固定 Schema 示例不一致**：`docs/backend/API.md` 的 site-config 示例缺 `learningOnlineCount/learningActiveCount`（及 `navItems/headerMenuItems/footerColumns/footerSlogan`，代码 schema 含默认值），且示例 `address:"南京市"` 与生产 `null` 不同。核对结论定稿后应同步 API.md（本批次禁止修改 API.md，故仅在此记录建议）。
4. **案例审计不覆盖内容字段**：`portfolio.updated` 的 `before/after` 只有 `isActive/sortOrder`。若希望内容回滚可审计，建议后续扩展审计内容字段（超出本批次范围，仅记录）。

## 5. 红线声明

- 本清单所有命令均为只读；备份、管理端编辑、发布、回滚全部为人工审批步骤，不由本清单自动执行。
- 本批次不执行任何生产写操作、不部署、不 push、不合并；产出仅 `docs/backend/issue-fix-execution-checklist.md`。
