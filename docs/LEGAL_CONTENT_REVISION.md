# 法律内容修订清单

> 状态：`REVIEW REQUIRED`。本清单仅记录法律页面与当前产品现实之间的待核对项，不构成法律意见。本轮不修改任何法律页面正文。

## 涉及页面

- `src/content/pages/privacy-policy.zh.mdx`
- `src/content/pages/privacy-policy.en.mdx`
- `src/content/pages/terms-of-service.zh.mdx`
- `src/content/pages/terms-of-service.en.mdx`

## 待法务与业务确认

- 产品定位：删除或改写仍将产品描述为通用 ShipAny SaaS、AI 建站引擎或模板服务的内容，使其与浮光AIGC官网、课程学习区和内部 Dashboard 一致。
- 交易模式：当前架构不提供官网课程在线支付、周期订阅或自助购买；条款中在线支付、订阅续费、退款和支付处理方的表述必须按实际线下课程订单流程复核。
- 账户关闭：V1 不提供用户自助注销。不得承诺当前产品中不存在的自助关闭入口；同时需明确可执行的账户与数据删除申请渠道。
- 数据范围：逐项确认实际收集的账户资料、课程资格、学习进度、提交附件、媒体、商务留言、IP/安全日志和审计记录，避免沿用模板字段。
- 第三方处理方：确认 better-auth 邮件服务、Cloudflare R2/Turnstile、腾讯云及其他实际供应商、处理目的和数据区域。
- 保存期限：为账户、验证记录、课程记录、提交附件、商务留言、访问日志、审计日志和备份分别确认期限与删除例外。
- 跨境与地区：确认数据存储地域、跨境传输机制和适用司法辖区，不从基础设施名称直接推断法律结论。
- 用户权利：确认访问、更正、删除、撤回同意、投诉及未成年人请求的实际联系渠道和处理时限。
- 中英文一致性：两种语言必须表达相同的主体、产品、处理活动、权利和争议解决规则；不能分别保留不同模板版本。

## 事实核对来源

- 产品和部署边界：[`backend/ARCHITECTURE.md`](./backend/ARCHITECTURE.md)、[`backend/DEPLOYMENT.md`](./backend/DEPLOYMENT.md)
- 身份、权限和数据安全：[`backend/SECURITY.md`](./backend/SECURITY.md)
- 数据实体与保存语义：[`backend/DATA_MODEL.md`](./backend/DATA_MODEL.md)
- 无公开课程支付决策：[`backend/adr/0004-no-public-course-payment.md`](./backend/adr/0004-no-public-course-payment.md)
- 自托管 PostgreSQL 决策：[`backend/adr/0001-self-host-postgresql.md`](./backend/adr/0001-self-host-postgresql.md)

法律正文只能在业务事实、处理方清单和适用法域由负责人确认后修订；完成后需要同时检查中英文页面、页脚入口和生效日期。
