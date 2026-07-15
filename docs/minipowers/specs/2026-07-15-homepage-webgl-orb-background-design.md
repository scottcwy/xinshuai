# 首页 WebGL 光球背景整合设计

## 目标

将现有 `OrbBackground` 从 `/dev/orb` 调试路由接入 `StarAIGCLanding`。效果只在首页路由 `/` 加载，但固定在浏览器视口中，因此用户从 Hero 向下滚动首页时仍持续可见；离开首页后组件随路由卸载。

## 已确认的视觉行为

- 参考站把 WebGL 光球、CSS 模糊层和 2D 星点作为固定视口背景，页面内容位于背景之上。
- 首页保留现有 Hero 五个局部渐变光斑，它们只强化首屏；固定 WebGL 背景贯穿整个首页滚动过程。
- WebGL 层不接收指针事件，不影响链接、按钮、键盘焦点或页面滚动。
- 其他官网页面、认证页、设置页、管理页和 `/dev/orb` 之外的路由不额外挂载首页背景。

## 方案选择

### 采用方案：在 `StarAIGCLanding` 内挂载

`StarAIGCLanding` 作为首页唯一装配入口，直接持有一个 `OrbBackground` 实例。背景位于首页容器的最低内容层，导航和 `main` 位于更高层。

该方案的边界最清楚：路由进入首页时挂载，离开首页时由 React 卸载并执行 WebGL、RAF 和事件监听清理；不需要在全局根布局中判断路由。

### 未采用方案

- 在全局根布局挂载并按路由隐藏：增加路由耦合，隐藏时仍容易保留图形资源。
- 把背景裁剪在 Hero 内：离开首屏后效果消失，不符合“首页向下滚动时保持存在”的要求。

## 组件与层级

首页结构调整为：

```text
StarAIGCLanding
├── OrbBackground                 fixed, z-index: 0, pointer-events: none
├── StarNavigation               fixed, z-index: 50
└── main                         relative, z-index: 10
    ├── StarHero                 保留局部 CSS 光斑
    └── 其余首页模块
```

首页根容器建立独立堆叠上下文，避免背景层影响页面外的悬浮组件。`main` 使用透明背景，让固定光球在所有首页模块背后可见；卡片和局部模块仍按现有玻璃层与表面色控制可读性。

## 动画与状态

- 默认参数继续使用参考值：160 个星点、32px 模糊、非交互式光球和参考旋转速度。
- 不增加页面级状态；所有逐帧状态继续留在 `OrbBackground` 的 effect 闭包中，不触发逐帧 React 更新。
- 修复减少动态模式：Shader 时间、旋转、星点移动和指针响应都必须冻结，保留静态光球与星点画面。
- 当用户在运行时切换 `prefers-reduced-motion` 时，组件立即停止或恢复时间推进。

## 降级与清理

- WebGL 不可用或 Shader 编译、链接失败时，显示现有静态 CSS 径向渐变降级层。
- 卸载时取消 RAF，移除 resize、媒体查询和可选指针监听，并释放 WebGL buffer、program 与已创建的 shader 资源。
- 背景始终设置 `aria-hidden="true"`，不进入可访问性树。

## 测试与验证

实现按测试先行：

1. 扩展首页契约测试，先证明首页尚未挂载 `OrbBackground`，再实现首页装配。
2. 为减少动态时间推进提取可测试的纯逻辑或等价契约，先验证失败，再修复实现。
3. 运行 WebGL 组件测试、首页契约测试、格式检查和生产构建。
4. 在真实浏览器验证：
   - 首页只有一个 WebGL 光球实例；
   - 从 Hero 滚动到页尾时固定背景仍存在；
   - 导航、按钮、切换控件和 FAQ 仍可交互；
   - `/about`、`/contact` 等其他路由没有首页光球实例；
   - 桌面端和 390px 移动端不溢出；
   - 减少动态模式呈现静态画面；
   - 控制台无 Shader、WebGL 清理或 hydration 错误。

## 变更范围

预计只修改：

- `src/blocks/staraigc/landing.tsx`
- `src/components/visuals/orb-background.tsx`
- 对应测试文件
- 必要时对 `src/styles/globals.css` 做最小层级调整

不修改首页文案、模块顺序、其他页面结构、路由元数据或后端代码。
