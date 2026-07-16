import {
  Clapperboard,
  GraduationCap,
  LibraryBig,
  Workflow,
} from 'lucide-react';

export const navItems = [
  { label: '首页', href: '/' },
  { label: '关于', href: '/about' },
  { label: '案例', href: '/portfolio' },
  { label: 'AIGC学院', href: '/academy' },
  { label: '联系我们', href: '/contact' },
] as const;

export const headerMenuItems = [
  { label: '案例', href: '/portfolio' },
  { label: 'AIGC', href: '/academy' },
  { label: '学员', href: '/team' },
  { label: '联系我们', href: '/contact' },
] as const;

export const heroContent = {
  eyebrow: '南京 · 服务全国',
  positioning: '让 AI 进入真实业务现场',
  title: '让 AI 进入',
  accent: '真实业务现场。',
  outline: '从概念到落地',
  description:
    '浮光AIGC立足南京，专注于 AI 应用落地。我们以机构化的专业思维，帮助企业客户与内容团队，将 AI 真正转化为可执行、可见效的解决方案。',
  primaryAction: { label: '预约业务咨询', href: '/contact' },
  secondaryAction: { label: '查看项目案例', href: '/portfolio' },
  note: '企业客户 · 内容团队 · AI 应用落地',
} as const;

export const ecosystemTools = [
  'ChatGPT',
  'Midjourney',
  'Runway',
  '可灵 AI',
  '即梦 AI',
  'ComfyUI',
  'Stable Diffusion',
  'Premiere',
  'Photoshop',
] as const;

export const companyContent = {
  label: '浮光AIGC的工作方式',
  title: '不只交付一组工具，而是让 AI 成为可运行的业务能力。',
  description:
    '我们从业务目标出发，将复杂需求拆解为清晰的流程、角色与交付标准，再选择合适的模型、工具和实施方式。技术是手段，最终标准是方案能否被团队使用，并在真实交付中产生结果。',
  principles: [
    {
      title: '业务目标',
      description: '从需要解决的问题开始，不从工具清单开始。',
    },
    { title: '流程设计', description: '拆解任务、数据、协作节点与风险边界。' },
    {
      title: '实施交付',
      description: '把方案做成团队能够实际运行的系统与内容。',
    },
    { title: '结果验证', description: '用真实交付结果持续校准效率与质量。' },
  ],
} as const;

export const coreBusinesses = [
  {
    title: '企业 AI 工作流',
    description:
      '围绕业务节点搭建可执行、可复用、可持续优化的 AI 流程与应用系统。',
    detail: '需求分析 · 流程设计 · 工具集成 · 交付验证',
    href: '/portfolio',
    action: '查看工作流案例',
    icon: Workflow,
    tone: 'indigo',
  },
  {
    title: '企业商业化影像',
    description:
      '以品牌与商业目标统筹策划、分镜、生成与后期，交付能够进入真实传播场景的影像内容。',
    detail: '创意策划 · 视觉定义 · AI 生成 · 成片交付',
    href: '/portfolio',
    action: '查看商业影像',
    icon: Clapperboard,
    tone: 'amber',
  },
  {
    title: '企业 AI 技能培训',
    description:
      '结合岗位、团队与真实项目设计培训，让学习结果沉淀为可复用的方法、SOP 与协作资产。',
    detail: '岗位调研 · 企业内训 · 项目实战 · 长期陪跑',
    href: '/contact',
    action: '咨询企业培训',
    icon: GraduationCap,
    tone: 'cyan',
  },
  {
    title: 'AI 知识学院',
    description:
      '将模型、指令、图像、影像与工作流知识组织成系统化、实践导向的学习路径。',
    detail: '系统课程 · 项目实践 · 方法库 · 持续更新',
    href: '/academy',
    action: '进入 AI 知识学院',
    icon: LibraryBig,
    tone: 'emerald',
  },
] as const;

export type StrengthMetric = {
  value: string;
  label: string;
  source: string;
};

export const strengthMetrics: readonly StrengthMetric[] = [];

export const faqContent = {
  label: '合作问答',
  title: '关于合作，你可能还想知道。',
  description:
    '从资料边界、方案调整到项目启动，这里整理了几个最常被问到的问题。',
  items: [
    {
      question: '项目资料与业务数据如何处理？',
      answer:
        '我们会在项目启动时与你确认数据的使用范围、权限和交付边界。敏感信息优先采用脱敏样本、最小权限或隔离环境处理；未经明确授权，项目资料不会被用于公开案例。',
    },
    {
      question: '合作方案可以随时调整吗？',
      answer:
        '可以。我们会先把目标拆成可验证的阶段，在每个里程碑根据结果调整优先级、交付范围与实施方式，避免一开始就把方案做得过大。',
    },
    {
      question: '不懂 AI 或编程也能合作吗？',
      answer:
        '完全可以。你只需说清业务目标、现有流程和实际阻力。工具选型、流程设计与技术实现由我们完成，并通过文档、培训或陪跑让团队真正用起来。',
    },
    {
      question: '如何开始一次 AI 落地合作？',
      answer:
        '先通过一次业务咨询对齐问题与目标，再选择一个最有价值、也最容易验证的场景做小范围试点。完成复盘后，再决定是继续优化、扩展到其他环节，还是暂停。',
    },
  ],
} as const;

export const ctaContent = {
  label: '业务咨询',
  title: '让 AI 从想法走向执行。',
  description:
    '告诉我们你的业务场景、团队目标与当前阻力，我们将一起判断 AI 适合从哪一个环节开始落地。',
  action: { label: '预约业务咨询', href: '/contact' },
  notes: ['从业务问题出发', '提供定制化方案', '面向真实交付'],
} as const;

export const footerColumns = [
  {
    title: '网站导航',
    links: [navItems[0], navItems[1], navItems[2], navItems[4]],
  },
  {
    title: '核心业务',
    links: [
      { label: '企业 AI 工作流', href: '/portfolio' },
      { label: '企业商业化影像', href: '/portfolio' },
      { label: '企业 AI 技能培训', href: '/contact' },
      { label: 'AI 知识学院', href: '/academy' },
    ],
  },
] as const;
