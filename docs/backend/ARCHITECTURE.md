# 后端架构

## 总体结构

```text
Browser
  -> Caddy :80/:443
  -> TanStack Start API :3000
       -> PostgreSQL
       -> Cloudflare R2
       -> ClamAV

Media Worker
  -> PostgreSQL media_jobs
  -> FFmpeg / FFprobe
  -> Cloudflare R2
```

只有 Caddy 对公网开放。API、PostgreSQL、ClamAV 和 Worker 位于 Docker 内部网络。PostgreSQL `5432` 和 API `3000` 不对公网发布。

## 应用边界

- `src/routes/api/`：鉴权、参数解析、调用业务服务、响应封装。
- `src/modules/`：课程、授权、作业、媒体、留言和审计等业务规则。
- `src/core/`：数据库、认证、R2、邮件和通用基础设施。
- `src/config/db/schema.postgres.ts`：生产数据库权威 Schema。

新业务沿用现有模块范式。路由不得直接承载状态机、复杂事务或 FFmpeg 工作。

## 官网内容配置

首页支持后台编辑，但不建设通用页面搭建器。数据库只接受两个固定内容文档：`site-config` 和 `home-content`，每个文档按语言保存草稿和已发布版本，并通过版本化 Zod Schema 校验结构。

- 后台编辑只修改草稿。
- 发布操作把校验后的草稿复制为公开版本。
- 官网只读取已发布版本。
- 发布使用乐观锁并写审计日志。
- 新增文档类型必须经过数据模型和 API 评审，不能由管理员任意创建 Key。

## 认证模型

### 官方前端

官网、学院和新管理后台共用 better-auth：

- 同一用户表和账号表。
- 同一 Session 生命周期和退出机制。
- 浏览器通过 `HttpOnly`、`Secure`、`SameSite=Lax` Cookie 携带 Session。
- 写请求执行 Origin/CSRF 校验。

### 旧管理后台兼容

旧管理后台继续使用：

```http
Authorization: Bearer <session_token>
```

兼容层只改变凭证的传输方式，不创建独立 JWT、用户表或角色表：

1. `POST /api/auth/login` 使用用户名和密码登录。
2. 用户名先解析到现有用户，再由 better-auth 校验密码并创建 Session。
3. 响应返回同一 Session Token。
4. Bearer 中间件从现有 session 表校验 token、有效期和用户状态。
5. 退出、禁用用户和 Session 过期对 Cookie 与 Bearer 同时生效。

### 权限

角色固定为 `admin`、`teacher`、`student`，实际授权以权限点为准：

- `admin`：所有后台能力。
- `teacher`：课程、章节、小节、作业、批改和学员进度。
- `student`：只访问自己的课程、进度和提交。

前端菜单过滤不构成安全边界，每个 API 必须做服务端权限和对象级权限检查。

## API 兼容边界

旧业务接口保持 `{ code, message, data }`，分页为 `data.list/data.total`。现有 ShipAny 通用接口使用 `data.items/data.total`，不得全局修改 `respPage()` 造成回归。两类接口在各自路由适配响应，业务服务只返回领域数据。

## 课程支付边界

- 官网不创建课程订单，不显示支付按钮，不调用支付回调。
- 通用 SaaS 支付模块保留，但不与课程授权连接。
- 课程订单仅表示后台登记的线下交易记录。
- 人工确认线下收款后，在同一事务中更新订单并创建或延长课程授权。
- 退款只登记线下处理结果并撤销课程授权，不调用在线支付 Provider。

## 单机约束

第一版接受单机故障域：CVM 停机时 API、数据库和转码同时不可用。通过 PostgreSQL 备份、R2 持久化、Docker 自动重启和可重建容器降低恢复成本，不在第一版引入 Kubernetes、数据库高可用或分布式队列。
