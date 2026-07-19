# ADR-0008：当前用户有效权限使用 `/api/me` 投影

状态：`accepted`

Dashboard 需要知道当前用户可展示哪些管理入口，但权限注册表、认证 Session 和当前用户有效权限是三个不同概念。系统使用 `GET /api/me/permissions` 按请求计算管理角色和有效权限码；没有有效 `admin/teacher` 管理角色时两个数组都为空，通过门禁后才汇总系统角色和自定义角色权限。响应设置 `Cache-Control: no-store`；不扩展 better-auth Session，也不新增 `/api/admin/me/permissions`。所有管理 API 仍独立执行管理角色门禁、权限码和对象级鉴权，因此该投影只服务 UI，不构成安全边界。
