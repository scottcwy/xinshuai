import { z } from 'zod';

export const SITE_CONTENT_KEYS = ['site-config', 'home-content'] as const;

export type SiteContentKey = (typeof SITE_CONTENT_KEYS)[number];

type SiteContentError = Error & { code: string };

function siteContentError(code: string, message: string): SiteContentError {
  const error = new Error(message) as SiteContentError;
  error.code = code;
  return error;
}

// ── shared primitives ──────────────────────────────────────────────

const safeHref = z
  .string()
  .min(1)
  .refine(
    (value) => {
      if (value.startsWith('/') && !value.startsWith('//')) return true;
      try {
        return new URL(value).protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'href 必须为站内路径或以 https 开头的完整 URL' }
  );

const serviceId = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[a-z0-9-]+$/);

const imageAssetId = z.string().min(1).max(128).nullable();

const contentText = z
  .string()
  .refine(
    (value) =>
      !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value) &&
      !/<[^>]*>/.test(value),
    { message: '文案不得包含控制字符或 HTML 标签' }
  );

const shortText = contentText.min(1).max(200);

const descriptionText = contentText.min(1).max(2000);

const faqAnswerText = contentText.min(1).max(5000);

const actionLabel = contentText.min(1).max(200);

// 导航/页脚链接；带 default 的字段用于向前兼容历史发布版本 JSON。
const navLinkSchema = z
  .object({
    label: contentText.min(1).max(50),
    href: safeHref,
  })
  .strict();

const DEFAULT_NAV_ITEMS = [
  { label: '首页', href: '/' },
  { label: '关于', href: '/about' },
  { label: 'TV', href: '/portfolio' },
  { label: 'AIGC学院', href: '/academy' },
  { label: '联系我们', href: '/contact' },
];

const DEFAULT_HEADER_MENU_ITEMS = [
  { label: 'TV', href: '/portfolio' },
  { label: 'AIGC', href: '/academy' },
  { label: '学员', href: '/team' },
  { label: '联系我们', href: '/contact' },
];

const DEFAULT_FOOTER_COLUMNS = [
  {
    title: '网站导航',
    links: [
      { label: '首页', href: '/' },
      { label: '关于', href: '/about' },
      { label: 'TV', href: '/portfolio' },
      { label: '联系我们', href: '/contact' },
    ],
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
];

// ── site-config schema ─────────────────────────────────────────────

const inquiryServiceSchema = z
  .object({
    id: serviceId,
    label: contentText.min(1).max(100),
    sortOrder: z.number().int().min(0).max(100000),
  })
  .strict();

// 首页「实时学习动态」展示数值；0 表示不展示该区块。
// 带 default 以兼容新字段之前已发布的历史版本 JSON。
const learningCount = z.number().int().min(0).max(100000000).default(0);

const siteConfigSchema = z
  .object({
    brandName: shortText,
    logoImageAssetId: imageAssetId,
    learningOnlineCount: learningCount,
    learningActiveCount: learningCount,
    contactEmail: z.string().min(1).max(254).email(),
    contactPhone: contentText.max(50).nullable(),
    address: contentText.max(500).nullable(),
    footerText: shortText,
    icpNumber: contentText.max(100).nullable(),
    icpUrl: z
      .string()
      .url()
      .refine((v) => v.startsWith('https://'), {
        message: 'icpUrl 必须以 https 开头',
      })
      .nullable(),
    inquiryServices: z
      .array(inquiryServiceSchema)
      .min(1)
      .max(20)
      .superRefine((items, ctx) => {
        const ids = new Set<string>();
        for (let i = 0; i < items.length; i++) {
          if (ids.has(items[i].id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'inquiryServices id 必须唯一',
              path: [i, 'id'],
            });
          }
          ids.add(items[i].id);
        }
      }),
    navItems: z.array(navLinkSchema).min(1).max(10).default(DEFAULT_NAV_ITEMS),
    headerMenuItems: z
      .array(navLinkSchema)
      .max(8)
      .default(DEFAULT_HEADER_MENU_ITEMS),
    footerColumns: z
      .array(
        z
          .object({
            title: shortText,
            links: z.array(navLinkSchema).min(1).max(10),
          })
          .strict()
      )
      .max(4)
      .default(DEFAULT_FOOTER_COLUMNS),
    footerSlogan: shortText.default('让 AI 进入真实业务现场'),
  })
  .strict();

// ── home-content schema ────────────────────────────────────────────

const actionSchema = z
  .object({
    label: actionLabel,
    href: safeHref,
  })
  .strict();

const heroSchema = z
  .object({
    eyebrow: shortText,
    positioning: shortText,
    title: shortText,
    accent: shortText,
    outline: shortText,
    description: descriptionText,
    primaryAction: actionSchema,
    secondaryAction: actionSchema,
    note: shortText,
    imageAssetId: imageAssetId,
  })
  .strict();

const principleSchema = z
  .object({
    id: serviceId,
    title: shortText,
    description: descriptionText,
    sortOrder: z.number().int().min(0).max(100000),
  })
  .strict();

const companySchema = z
  .object({
    label: shortText,
    title: shortText,
    description: descriptionText,
    principles: z
      .array(principleSchema)
      .min(1)
      .max(6)
      .superRefine((items, ctx) => {
        const ids = new Set<string>();
        for (let i = 0; i < items.length; i++) {
          if (ids.has(items[i].id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'principles id 必须唯一',
              path: [i, 'id'],
            });
          }
          ids.add(items[i].id);
        }
      }),
  })
  .strict();

const businessSchema = z
  .object({
    id: serviceId,
    title: shortText,
    description: descriptionText,
    detail: shortText,
    href: safeHref,
    actionLabel,
    sortOrder: z.number().int().min(0).max(100000),
  })
  .strict();

const faqItemSchema = z
  .object({
    id: serviceId,
    question: shortText,
    answer: faqAnswerText,
    sortOrder: z.number().int().min(0).max(100000),
  })
  .strict();

const faqSchema = z
  .object({
    label: shortText,
    title: shortText,
    description: descriptionText,
    items: z
      .array(faqItemSchema)
      .max(20)
      .superRefine((items, ctx) => {
        const ids = new Set<string>();
        for (let i = 0; i < items.length; i++) {
          if (ids.has(items[i].id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'faq items id 必须唯一',
              path: [i, 'id'],
            });
          }
          ids.add(items[i].id);
        }
      }),
  })
  .strict();

const ctaSchema = z
  .object({
    label: shortText,
    title: shortText,
    description: descriptionText,
    action: actionSchema,
    notes: z.array(z.string().min(1).max(200)).max(6),
  })
  .strict();

// 以下四段为后加字段，全部带 default 以兼容历史发布版本 JSON。

const DEFAULT_BUSINESSES_SECTION = {
  title: '四项核心业务，指向同一个结果：',
  accent: 'AI 真正进入交付。',
  description:
    '从系统、影像到组织能力与知识体系，浮光AIGC以一致的专业标准推进实施。',
};

const businessesSectionSchema = z
  .object({
    title: shortText,
    accent: shortText,
    description: descriptionText,
  })
  .strict()
  .default(DEFAULT_BUSINESSES_SECTION);

const DEFAULT_FEATURED_CASES = {
  label: '真实交付',
  title: '用案例证明落地。',
  actionLabel: '查看全部案例',
};

const featuredCasesSchema = z
  .object({
    label: shortText,
    title: shortText,
    actionLabel: shortText,
  })
  .strict()
  .default(DEFAULT_FEATURED_CASES);

const feedbackItemSchema = z
  .object({
    id: serviceId,
    quote: descriptionText,
    author: shortText,
    project: shortText,
    sortOrder: z.number().int().min(0).max(100000),
  })
  .strict();

const DEFAULT_FEEDBACK = {
  label: '合作反馈',
  title: '来自项目现场的',
  accent: '真实回声。',
  description:
    '工具会更新，业务目标不会。我们更关心方案进入团队后，是否真的变得清楚、稳定、可执行。',
  badge: '项目合作反馈',
  highlight: '流程更清晰',
  items: [
    {
      id: 'workflow',
      quote:
        '以前团队讨论的是该用哪个 AI 工具，现在我们会先把业务问题拆成流程，再判断 AI 应该进入哪个环节。方案更容易执行，也更容易持续优化。',
      author: '企业 AI 工作流合作方（匿名）',
      project: '销售运营项目',
      sortOrder: 0,
    },
    {
      id: 'imaging',
      quote:
        '从创意方向、生成素材到后期交付都被放进同一套标准里，沟通不再停留在“感觉差不多”，每一步都有明确依据。',
      author: '商业影像合作方（匿名）',
      project: '品牌内容项目',
      sortOrder: 1,
    },
    {
      id: 'training',
      quote:
        '培训没有堆工具清单，而是直接围绕岗位任务练习。团队回到工作现场后，知道下一步应该怎么用。',
      author: '企业培训合作方（匿名）',
      project: '团队能力建设',
      sortOrder: 2,
    },
    {
      id: 'content-ops',
      quote:
        '内容生产终于从零散尝试变成稳定流程，选题、资料检索和多平台改写之间的衔接清楚了很多。',
      author: '内容运营合作方（匿名）',
      project: '内容工作流项目',
      sortOrder: 3,
    },
  ],
};

const feedbackSchema = z
  .object({
    label: shortText,
    title: shortText,
    accent: shortText,
    description: descriptionText,
    badge: shortText,
    highlight: shortText,
    items: z
      .array(feedbackItemSchema)
      .min(1)
      .max(6)
      .superRefine((items, ctx) => {
        const ids = new Set<string>();
        for (let i = 0; i < items.length; i++) {
          if (ids.has(items[i].id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'feedback items id 必须唯一',
              path: [i, 'id'],
            });
          }
          ids.add(items[i].id);
        }
      }),
  })
  .strict()
  .default(DEFAULT_FEEDBACK);

const DEFAULT_LEARNING = {
  title: '实时学习动态',
  description: '此刻正在浮光AIGC中学习与探索的同行者',
  liveLabel: '实时',
  activeLabel: '正在学习',
  onlineLabel: '当前在线',
  shareLabel: '学习占比',
  browsingLabel: '在线浏览',
  signalTitle: '近 60 分钟活跃趋势',
  signalDescription: '基于当前在线状态生成的实时学习信号',
  compositionTitle: '当前会话构成',
  compositionDescription: '学习用户与其他在线访客的实时比例',
};

const learningSchema = z
  .object({
    title: shortText,
    description: shortText,
    liveLabel: shortText,
    activeLabel: shortText,
    onlineLabel: shortText,
    shareLabel: shortText,
    browsingLabel: shortText,
    signalTitle: shortText,
    signalDescription: shortText,
    compositionTitle: shortText,
    compositionDescription: shortText,
  })
  .strict()
  .default(DEFAULT_LEARNING);

const homeContentSchema = z
  .object({
    hero: heroSchema,
    company: companySchema,
    businesses: z
      .array(businessSchema)
      .min(1)
      .max(8)
      .superRefine((items, ctx) => {
        const ids = new Set<string>();
        for (let i = 0; i < items.length; i++) {
          if (ids.has(items[i].id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'businesses id 必须唯一',
              path: [i, 'id'],
            });
          }
          ids.add(items[i].id);
        }
      }),
    faq: faqSchema,
    cta: ctaSchema,
    businessesSection: businessesSectionSchema,
    featuredCases: featuredCasesSchema,
    feedback: feedbackSchema,
    learning: learningSchema,
  })
  .strict();

// ── per-key schemas ────────────────────────────────────────────────

const SCHEMAS: Record<SiteContentKey, z.ZodTypeAny> = {
  'site-config': siteConfigSchema,
  'home-content': homeContentSchema,
};

const DEFAULT_SITE_CONFIG = {
  brandName: '浮光AIGC',
  logoImageAssetId: null,
  learningOnlineCount: 0,
  learningActiveCount: 0,
  contactEmail: 'hello@staraigc.cn',
  contactPhone: null,
  address: null,
  footerText: '浮光AIGC',
  icpNumber: null,
  icpUrl: null,
  inquiryServices: [
    { id: 'ai-workflow', label: '企业 AI 工作流', sortOrder: 0 },
  ],
  navItems: DEFAULT_NAV_ITEMS,
  headerMenuItems: DEFAULT_HEADER_MENU_ITEMS,
  footerColumns: DEFAULT_FOOTER_COLUMNS,
  footerSlogan: '让 AI 进入真实业务现场',
} as const;

const DEFAULT_HOME_CONTENT = {
  hero: {
    eyebrow: '南京 · 服务全国',
    positioning: '让 AI 进入真实业务现场',
    title: '让 AI 进入',
    accent: '真实业务现场。',
    outline: '从概念到落地',
    description: '首页说明',
    primaryAction: { label: '预约业务咨询', href: '/contact' },
    secondaryAction: { label: '查看项目案例', href: '/portfolio' },
    note: '企业客户 · 内容团队 · AI 应用落地',
    imageAssetId: null,
  },
  company: {
    label: '浮光AIGC的工作方式',
    title: '工作方式标题',
    description: '工作方式说明',
    principles: [
      {
        id: 'business-goal',
        title: '业务目标',
        description: '说明',
        sortOrder: 0,
      },
    ],
  },
  businesses: [
    {
      id: 'ai-workflow',
      title: '企业 AI 工作流',
      description: '说明',
      detail: '需求分析 · 流程设计',
      href: '/portfolio',
      actionLabel: '查看案例',
      sortOrder: 0,
    },
  ],
  faq: {
    label: '合作问答',
    title: '关于合作',
    description: '说明',
    items: [
      {
        id: 'data-boundary',
        question: '如何处理资料？',
        answer: '回答',
        sortOrder: 0,
      },
    ],
  },
  cta: {
    label: '业务咨询',
    title: '让 AI 从想法走向执行。',
    description: '说明',
    action: { label: '预约业务咨询', href: '/contact' },
    notes: ['从业务问题出发'],
  },
  businessesSection: DEFAULT_BUSINESSES_SECTION,
  featuredCases: DEFAULT_FEATURED_CASES,
  feedback: DEFAULT_FEEDBACK,
  learning: DEFAULT_LEARNING,
} as const;

export function defaultSiteContent(key: SiteContentKey) {
  return key === 'site-config' ? DEFAULT_SITE_CONFIG : DEFAULT_HOME_CONTENT;
}

// ── public API ─────────────────────────────────────────────────────

export function assertSiteContentKey(
  value: string
): asserts value is SiteContentKey {
  if (!SITE_CONTENT_KEYS.includes(value as SiteContentKey)) {
    throw siteContentError('INVALID_CONTENT_KEY', '站点内容 Key 无效');
  }
}

export function parseSiteContentForKey(key: string, value: unknown) {
  assertSiteContentKey(key);
  const schema = SCHEMAS[key];
  const result = schema.safeParse(value);
  if (!result.success) {
    throw siteContentError('SITE_CONTENT_SCHEMA_INVALID', result.error.message);
  }
  return result.data;
}

// 站点内容 schema 版本迁移链：读取 schemaVersion=V 的内容时，依次执行
// MIGRATIONS[1..V] 把内容规整到当前 SCHEMAS 可解析形态；v1 为当前版本，恒等。
// 缺任一环或版本超出支持范围一律抛稳定错误码，不把内部细节暴露给调用方。
export const MIGRATIONS: Record<number, (content: unknown) => unknown> = {
  1: (content) => content,
};

const SITE_CONTENT_SCHEMA_TOO_NEW_MESSAGE = '站点内容数据版本暂不支持';

function migrateStoredContent(content: unknown, schemaVersion: number) {
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw siteContentError(
      'SITE_CONTENT_SCHEMA_TOO_NEW',
      SITE_CONTENT_SCHEMA_TOO_NEW_MESSAGE
    );
  }
  let current = content;
  for (let version = 1; version <= schemaVersion; version += 1) {
    const migrate = MIGRATIONS[version];
    if (typeof migrate !== 'function') {
      throw siteContentError(
        'SITE_CONTENT_SCHEMA_TOO_NEW',
        SITE_CONTENT_SCHEMA_TOO_NEW_MESSAGE
      );
    }
    current = migrate(current);
  }
  return current;
}

export function parseStoredSiteContentForKey(
  key: string,
  value: string,
  schemaVersion = 1
): Record<string, unknown> {
  assertSiteContentKey(key);
  try {
    const content = migrateStoredContent(JSON.parse(value), schemaVersion);
    return parseSiteContentForKey(key, content) as Record<string, unknown>;
  } catch (error) {
    if ((error as { code?: string })?.code === 'INVALID_CONTENT_KEY') {
      throw error;
    }
    if ((error as { code?: string })?.code === 'SITE_CONTENT_SCHEMA_TOO_NEW') {
      throw error;
    }
    throw siteContentError('INTERNAL_ERROR', '站点内容数据损坏');
  }
}

export function parseSiteContentPayload(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw siteContentError(
      'VALIDATION_ERROR',
      '站点内容必须是结构化 JSON 对象'
    );
  }

  try {
    return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  } catch {
    throw siteContentError('VALIDATION_ERROR', '站点内容不是有效 JSON');
  }
}

export function parseStoredSiteContent(value: string) {
  try {
    return parseSiteContentPayload(JSON.parse(value));
  } catch (error) {
    if ((error as { code?: string })?.code === 'VALIDATION_ERROR') throw error;
    throw siteContentError('INTERNAL_ERROR', '站点内容数据损坏');
  }
}
