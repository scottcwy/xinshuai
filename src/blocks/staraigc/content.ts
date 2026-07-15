import {
  Aperture,
  Bot,
  BrainCircuit,
  Building2,
  Clapperboard,
  Clock3,
  Image,
  Layers3,
  MessagesSquare,
  Palette,
  Rocket,
  Sparkles,
  UsersRound,
  WandSparkles,
  Workflow,
} from 'lucide-react';

export const navItems = [
  { label: '首页', href: '/' },
  { label: '关于', href: '/about' },
  { label: '案例', href: '/portfolio' },
  { label: 'AIGC学院', href: '/academy' },
  { label: '联系我们', href: '/contact' },
] as const;

export const aboutNavItems = [
  { label: '公司', href: '/about' },
  { label: '团队', href: '/team' },
] as const;

export const heroContent = {
  eyebrow: '2026 课程体系全面升级',
  positioning: '让 AI 进入真实业务现场',
  title: '让 AI 进入',
  accent: '真实业务现场。',
  outline: '从技能到成果',
  description:
    '面向创作者与企业团队的 AIGC 实战培训。把 Prompt、图像、视频与工作流真正串起来，完成可以交付的商业作品。',
  primaryAction: { label: '咨询课程方案', href: '/contact' },
  note: '零基础可学 · 实战项目驱动 · 支持企业定制内训',
} as const;

export const ecosystemTools = [
  'ChatGPT',
  'Midjourney',
  'Runway',
  '可灵 AI',
  'ComfyUI',
  'Stable Diffusion',
  'Premiere',
  'Photoshop',
] as const;

export const courseFamilies = [
  {
    title: 'Prompt Engineering',
    description:
      '建立可复用的指令方法，理解模型边界，把模糊需求拆成稳定、可评估的 AI 工作流程。',
    features: ['结构化提示词', '任务拆解', '工作流复用'],
    accent: 'purple',
    icon: BrainCircuit,
    featured: true,
  },
  {
    title: 'AI 影视导演课',
    description:
      '从选题、剧本、分镜到动态生成与后期，把 AI 影像制作组织成完整导演流程。',
    features: ['剧本与分镜', '镜头一致性', '成片交付'],
    accent: 'amber',
    icon: Clapperboard,
  },
  {
    title: 'AI 图像设计实战',
    description:
      '掌握视觉风格、角色一致性与商业画面生产，建立可持续迭代的图像资产库。',
    features: ['视觉风格控制', '角色一致性', '商业物料'],
    accent: 'cyan',
    icon: Palette,
  },
  {
    title: 'AIGC 短片实战营',
    description:
      '以真实项目为主线完成一支短片，集中训练创意、生成、剪辑和作品表达。',
    features: ['项目制训练', '导师反馈', '完整作品'],
    accent: 'green',
    icon: Aperture,
    featured: true,
  },
] as const;

export const learningPaths = [
  {
    id: 'creator',
    emoji: '🎬',
    title: '个人创作者路径',
    subtitle: '从工具入门到独立完成作品',
    panelTitle: '创作者实战成长路线',
    description:
      '用项目带动学习，在真实作品中掌握提示词、视觉控制、视频生成和后期表达。',
    tags: ['零基础友好', '作品驱动', '导师反馈'],
    progressLabel: '课程实践占比',
    progress: 78,
    metrics: [
      '每个阶段都有可展示成果',
      '覆盖图像、视频与完整短片',
      '形成个人可复用的 AI 工作流',
    ],
  },
  {
    id: 'enterprise',
    emoji: '🏢',
    title: '企业团队路径',
    subtitle: '把 AI 能力嵌入业务协作流程',
    panelTitle: '企业 AIGC 能力建设',
    description:
      '围绕团队的内容生产、品牌视觉和营销场景定制训练，让工具真正进入日常协作。',
    tags: ['岗位定制', '业务案例', '团队共创'],
    progressLabel: '业务场景匹配度',
    progress: 86,
    metrics: [
      '按岗位与业务目标定制内容',
      '沉淀团队提示词与流程资产',
      '支持集中培训和长期陪跑',
    ],
  },
] as const;

export const academyResources = [
  {
    type: '核心课程',
    duration: '系统学习',
    title: 'Prompt Engineering：AI 指令工程精讲',
    description: '从模型理解到复杂任务拆解，搭建稳定可复用的指令系统。',
    image: '/meeai-index2/blog/img-1.jpg',
    href: '/academy',
  },
  {
    type: '导演课程',
    duration: '项目实战',
    title: 'AI 影视导演课：从剧本到成片',
    description: '用导演思维组织 AI 工具，完成叙事、分镜、镜头与后期。',
    image: '/meeai-index2/blog/img-2.jpg',
    href: '/academy',
  },
  {
    type: '视觉课程',
    duration: '商业应用',
    title: 'AI 图像设计：从入门到商业交付',
    description: '掌握风格控制和一致性生产，让图像能力服务真实项目。',
    image: '/meeai-index2/blog/img-3.jpg',
    href: '/academy',
  },
] as const;

export const outcomes = [
  {
    title: '缩短创作周期',
    description: '把重复检索、试错和基础生产交给结构化 AI 工作流。',
    badge: '效率提升',
    accent: 'blue',
    icon: Clock3,
  },
  {
    title: '提高内容产能',
    description: '建立批量生产与快速迭代能力，同时保持风格一致。',
    badge: '稳定输出',
    accent: 'purple',
    icon: Rocket,
  },
  {
    title: '面向商业交付',
    description: '从“会生成”升级到理解需求、控制质量并完成交付。',
    badge: '真实项目',
    accent: 'green',
    icon: Building2,
  },
  {
    title: '形成工作流资产',
    description: '沉淀提示词、模型参数、素材规范与协作流程。',
    badge: '可复用',
    accent: 'pink',
    icon: Workflow,
  },
  {
    title: '掌握跨媒介表达',
    description: '在文字、图像、视频和声音之间建立完整创作链路。',
    badge: '多模态',
    accent: 'amber',
    icon: Layers3,
  },
  {
    title: '提升团队协作',
    description: '让创意、运营和业务团队使用同一套 AI 生产语言。',
    badge: '团队共创',
    accent: 'cyan',
    icon: UsersRound,
  },
] as const;

export const proofCards = [
  {
    role: '内容创作者',
    title: '把零散工具组合成一套稳定的创作方法',
    description: '适合希望独立完成视觉内容、短片或个人品牌项目的学习者。',
    icon: WandSparkles,
  },
  {
    role: '设计与营销团队',
    title: '让 AI 成为内容生产与品牌表达的共同能力',
    description: '适合需要提高产能、统一风格和加快营销响应的团队。',
    icon: Image,
  },
  {
    role: '企业管理者',
    title: '用业务问题定义培训，而不是从工具清单出发',
    description: '适合希望推动岗位能力升级、搭建企业 AI 工作流的组织。',
    icon: Bot,
  },
] as const;

export const coursePlans = [
  {
    name: '入门体验',
    audience: '适合希望快速建立整体认知的学习者',
    value: '短期课',
    features: ['核心工具认识', '基础提示词方法', '小型实战任务'],
    action: '咨询近期课程',
  },
  {
    name: '系统进阶',
    audience: '适合希望形成完整作品与工作流的学习者',
    value: '系统课',
    features: ['完整课程体系', '项目制实战', '导师反馈', '作品交付'],
    action: '获取课程方案',
    recommended: true,
  },
  {
    name: '企业内训',
    audience: '适合团队、机构与企业业务部门',
    value: '定制',
    features: ['岗位与场景调研', '定制课程内容', '团队实战共创'],
    action: '联系企业培训',
  },
] as const;

export const faqItems = [
  {
    question: '没有 AI 或设计基础，可以参加课程吗？',
    answer:
      '可以。课程会从工具与方法基础开始，通过阶段任务逐步进入图像、视频和完整项目。',
  },
  {
    question: '课程是线上还是线下？',
    answer:
      '不同班型会有不同安排。请通过联系我们页面说明所在城市和期望课程，我们会提供近期方案。',
  },
  {
    question: '如何判断自己适合哪一门课？',
    answer:
      '可以告诉我们你的职业、已有基础和希望完成的作品类型，我们会建议更合适的学习路径。',
  },
  {
    question: '是否提供企业 AIGC 培训？',
    answer: '提供。企业培训会结合岗位、品牌内容和真实业务场景进行调研与定制。',
  },
] as const;

export const ctaContent = {
  eyebrow: '课程咨询现已开放',
  title: '准备好把 AI 变成',
  accent: '真正可用的能力了吗？',
  description:
    '告诉我们你的基础、目标和希望完成的项目，我们会为你匹配合适的课程或企业培训方案。',
  action: { label: '前往联系我们', href: '/contact' },
  notes: ['零基础可学', '实战项目驱动', '支持企业定制'],
} as const;

export const footerColumns = [
  {
    title: '网站导航',
    links: [
      navItems[0],
      ...aboutNavItems,
      navItems[2],
      navItems[3],
      navItems[4],
    ],
  },
  {
    title: '学习入口',
    links: [
      { label: 'AIGC 学院', href: '/academy' },
      { label: '学员登录', href: 'https://academy.staraigc.cn' },
      { label: '课程咨询', href: '/contact' },
    ],
  },
] as const;

export const sectionIcons = {
  resources: Sparkles,
  contact: MessagesSquare,
} as const;
