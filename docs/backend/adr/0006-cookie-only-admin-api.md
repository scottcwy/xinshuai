# ADR-0006：废弃旧后台兼容并统一 Cookie API

状态：accepted

`mg.staraigc.cn` 完全废弃，`/admin` 成为唯一管理后台。官网、`/learn` 和 `/admin` 只使用 better-auth Cookie Session；后端不再提供 Bearer Session、旧登录、旧路径、旧字段或 `data.list` 响应兼容。这个决策用单一认证与 API 契约换取更小的攻击面和维护成本，并替代 ADR-0002。
