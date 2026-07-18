# ADR-0002：统一 better-auth Session 并兼容旧 Bearer 接口

状态：superseded by ADR-0006

官网、学院和新管理后台使用同一套 better-auth Cookie Session；旧管理后台允许通过 Authorization Bearer 传递同一 Session Token。兼容层不发行独立 JWT，也不维护第二套用户、密码或权限数据，从而让禁用、退出和过期行为保持一致。
