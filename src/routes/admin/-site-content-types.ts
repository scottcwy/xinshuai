import { z } from 'zod';

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function valueOf(input: UnknownRecord, camel: string, snake: string) {
  return input[camel] ?? input[snake];
}

function stringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function nullableString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function integerValue(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isInteger(value)
    ? value
    : fallback;
}

function nullableInteger(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

export type SiteContentKey = 'site-config' | 'home-content';

export interface SiteContentDocument {
  key: string;
  draft: unknown;
  schemaVersion: number;
  version: number;
  publishedVersion: number | null;
  publishedAt: string | null;
  published: unknown;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface SiteContentVersion {
  id: string;
  version: number;
  content: unknown;
  publishedBy: string | null;
  publishedAt: string | null;
  sourceVersionId: string | null;
}

export function normalizeSiteContentDocument(
  input: unknown
): SiteContentDocument {
  const item = record(input);
  return {
    key: stringValue(item.key),
    draft: valueOf(item, 'draft', 'draft_json') ?? {},
    schemaVersion: integerValue(
      valueOf(item, 'schemaVersion', 'schema_version'),
      1
    ),
    version: integerValue(item.version),
    publishedVersion: nullableInteger(
      valueOf(item, 'publishedVersion', 'published_version')
    ),
    publishedAt: nullableString(valueOf(item, 'publishedAt', 'published_at')),
    published: valueOf(item, 'published', 'published_json') ?? null,
    updatedBy: nullableString(valueOf(item, 'updatedBy', 'updated_by')),
    updatedAt: nullableString(valueOf(item, 'updatedAt', 'updated_at')),
  };
}

export function normalizeSiteContentVersion(
  input: unknown
): SiteContentVersion {
  const item = record(input);
  return {
    id: stringValue(item.id),
    version: integerValue(item.version),
    content: valueOf(item, 'content', 'content_json') ?? {},
    publishedBy: nullableString(valueOf(item, 'publishedBy', 'published_by')),
    publishedAt: nullableString(valueOf(item, 'publishedAt', 'published_at')),
    sourceVersionId: nullableString(
      valueOf(item, 'sourceVersionId', 'source_version_id')
    ),
  };
}

export function normalizeSiteContentVersions(input: unknown) {
  const items = Array.isArray(input) ? input : record(input).items;
  return Array.isArray(items) ? items.map(normalizeSiteContentVersion) : [];
}

export interface SiteConfigInquiryService {
  id: string;
  label: string;
  sortOrder: number;
}

export interface SiteContentNavLink {
  label: string;
  href: string;
}

export interface SiteConfigFooterColumn {
  title: string;
  links: SiteContentNavLink[];
}

export interface SiteConfigDraft {
  brandName: string;
  logoImageAssetId: string | null;
  learningOnlineCount: number;
  learningActiveCount: number;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  footerText: string;
  icpNumber: string | null;
  icpUrl: string | null;
  inquiryServices: SiteConfigInquiryService[];
  navItems: SiteContentNavLink[];
  headerMenuItems: SiteContentNavLink[];
  footerColumns: SiteConfigFooterColumn[];
  footerSlogan: string;
}

export interface SiteContentAction {
  label: string;
  href: string;
}

export interface HomeContentHero {
  eyebrow: string;
  positioning: string;
  title: string;
  accent: string;
  outline: string;
  description: string;
  primaryAction: SiteContentAction;
  secondaryAction: SiteContentAction;
  note: string;
  imageAssetId: string | null;
}

export interface HomeContentPrinciple {
  id: string;
  title: string;
  description: string;
  sortOrder: number;
}

export interface HomeContentBusiness {
  id: string;
  title: string;
  description: string;
  detail: string;
  href: string;
  actionLabel: string;
  sortOrder: number;
}

export interface HomeContentFaqItem {
  id: string;
  question: string;
  answer: string;
  sortOrder: number;
}

export interface HomeContentFeedbackItem {
  id: string;
  quote: string;
  author: string;
  project: string;
  sortOrder: number;
}

export interface HomeContentDraft {
  hero: HomeContentHero;
  company: {
    label: string;
    title: string;
    description: string;
    principles: HomeContentPrinciple[];
  };
  businesses: HomeContentBusiness[];
  faq: {
    label: string;
    title: string;
    description: string;
    items: HomeContentFaqItem[];
  };
  cta: {
    label: string;
    title: string;
    description: string;
    action: SiteContentAction;
    notes: string[];
  };
  businessesSection: {
    title: string;
    accent: string;
    description: string;
  };
  featuredCases: {
    label: string;
    title: string;
    actionLabel: string;
  };
  feedback: {
    label: string;
    title: string;
    accent: string;
    description: string;
    badge: string;
    highlight: string;
    items: HomeContentFeedbackItem[];
  };
  learning: {
    title: string;
    description: string;
    liveLabel: string;
    activeLabel: string;
    onlineLabel: string;
    shareLabel: string;
    browsingLabel: string;
    signalTitle: string;
    signalDescription: string;
    compositionTitle: string;
    compositionDescription: string;
  };
}

const serviceIdSchema = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[a-z0-9-]+$/, '标识只能包含小写字母、数字和连字符');
const contentTextSchema = z
  .string()
  .refine(
    (value) =>
      !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value) &&
      !/<[^>]*>/.test(value),
    '文案包含不可用字符，请删除格式标签后再保存'
  );
const shortTextSchema = contentTextSchema.min(1).max(200);
const longTextSchema = contentTextSchema.min(1).max(2000);
const safeHrefSchema = z
  .string()
  .min(1)
  .refine((value) => {
    if (value.startsWith('/') && !value.startsWith('//')) return true;
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, '链接请填写官网页面路径或安全网址');
const imageAssetSchema = z.string().min(1).max(128).nullable();
const sortOrderSchema = z.number().int().min(0).max(100000);
const actionSchema = z
  .object({
    label: shortTextSchema,
    href: safeHrefSchema,
  })
  .strict();
const navLinkSchema = z
  .object({
    label: contentTextSchema.min(1).max(50),
    href: safeHrefSchema,
  })
  .strict();

function assertUniqueIds(
  items: readonly { id: string }[],
  context: z.RefinementCtx,
  label: string
) {
  const ids = new Set<string>();
  items.forEach((item, index) => {
    if (ids.has(item.id)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${label}标识必须唯一`,
        path: [index, 'id'],
      });
    }
    ids.add(item.id);
  });
}

const learningCountSchema = z.number().int().min(0).max(100000000);

export const siteConfigDraftSchema = z
  .object({
    brandName: shortTextSchema,
    logoImageAssetId: imageAssetSchema,
    learningOnlineCount: learningCountSchema,
    learningActiveCount: learningCountSchema,
    contactEmail: z.string().email('请输入有效邮箱').max(254),
    contactPhone: contentTextSchema.max(50).nullable(),
    address: contentTextSchema.max(500).nullable(),
    footerText: shortTextSchema,
    icpNumber: contentTextSchema.max(100).nullable(),
    icpUrl: z
      .string()
      .url()
      .refine(
        (value) => value.startsWith('https://'),
        'ICP备案链接必须使用 HTTPS'
      )
      .nullable(),
    inquiryServices: z
      .array(
        z
          .object({
            id: serviceIdSchema,
            label: contentTextSchema.min(1).max(100),
            sortOrder: sortOrderSchema,
          })
          .strict()
      )
      .min(1, '至少保留一项留言服务')
      .max(20)
      .superRefine((items, context) =>
        assertUniqueIds(items, context, '留言服务')
      ),
    navItems: z.array(navLinkSchema).min(1, '至少保留一个导航项').max(10),
    headerMenuItems: z.array(navLinkSchema).max(8),
    footerColumns: z
      .array(
        z
          .object({
            title: shortTextSchema,
            links: z
              .array(navLinkSchema)
              .min(1, '每个栏目至少一个链接')
              .max(10),
          })
          .strict()
      )
      .max(4),
    footerSlogan: shortTextSchema,
  })
  .strict();

const principleSchema = z
  .object({
    id: serviceIdSchema,
    title: shortTextSchema,
    description: longTextSchema,
    sortOrder: sortOrderSchema,
  })
  .strict();
const businessSchema = z
  .object({
    id: serviceIdSchema,
    title: shortTextSchema,
    description: longTextSchema,
    detail: shortTextSchema,
    href: safeHrefSchema,
    actionLabel: shortTextSchema,
    sortOrder: sortOrderSchema,
  })
  .strict();
const faqItemSchema = z
  .object({
    id: serviceIdSchema,
    question: shortTextSchema,
    answer: contentTextSchema.min(1).max(5000),
    sortOrder: sortOrderSchema,
  })
  .strict();
const feedbackItemSchema = z
  .object({
    id: serviceIdSchema,
    quote: longTextSchema,
    author: shortTextSchema,
    project: shortTextSchema,
    sortOrder: sortOrderSchema,
  })
  .strict();

export const homeContentDraftSchema = z
  .object({
    hero: z
      .object({
        eyebrow: shortTextSchema,
        positioning: shortTextSchema,
        title: shortTextSchema,
        accent: shortTextSchema,
        outline: shortTextSchema,
        description: longTextSchema,
        primaryAction: actionSchema,
        secondaryAction: actionSchema,
        note: shortTextSchema,
        imageAssetId: imageAssetSchema,
      })
      .strict(),
    company: z
      .object({
        label: shortTextSchema,
        title: shortTextSchema,
        description: longTextSchema,
        principles: z
          .array(principleSchema)
          .min(1)
          .max(6)
          .superRefine((items, context) =>
            assertUniqueIds(items, context, '原则')
          ),
      })
      .strict(),
    businesses: z
      .array(businessSchema)
      .min(1)
      .max(8)
      .superRefine((items, context) => assertUniqueIds(items, context, '业务')),
    faq: z
      .object({
        label: shortTextSchema,
        title: shortTextSchema,
        description: longTextSchema,
        items: z
          .array(faqItemSchema)
          .max(20)
          .superRefine((items, context) =>
            assertUniqueIds(items, context, 'FAQ')
          ),
      })
      .strict(),
    cta: z
      .object({
        label: shortTextSchema,
        title: shortTextSchema,
        description: longTextSchema,
        action: actionSchema,
        notes: z.array(contentTextSchema.min(1).max(200)).max(6),
      })
      .strict(),
    businessesSection: z
      .object({
        title: shortTextSchema,
        accent: shortTextSchema,
        description: longTextSchema,
      })
      .strict(),
    featuredCases: z
      .object({
        label: shortTextSchema,
        title: shortTextSchema,
        actionLabel: shortTextSchema,
      })
      .strict(),
    feedback: z
      .object({
        label: shortTextSchema,
        title: shortTextSchema,
        accent: shortTextSchema,
        description: longTextSchema,
        badge: shortTextSchema,
        highlight: shortTextSchema,
        items: z
          .array(feedbackItemSchema)
          .min(1, '至少保留一条评价')
          .max(6)
          .superRefine((items, context) =>
            assertUniqueIds(items, context, '评价')
          ),
      })
      .strict(),
    learning: z
      .object({
        title: shortTextSchema,
        description: shortTextSchema,
        liveLabel: shortTextSchema,
        activeLabel: shortTextSchema,
        onlineLabel: shortTextSchema,
        shareLabel: shortTextSchema,
        browsingLabel: shortTextSchema,
        signalTitle: shortTextSchema,
        signalDescription: shortTextSchema,
        compositionTitle: shortTextSchema,
        compositionDescription: shortTextSchema,
      })
      .strict(),
  })
  .strict();

const DEFAULT_SITE_CONFIG: SiteConfigDraft = {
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
  navItems: [
    { label: '首页', href: '/' },
    { label: '关于', href: '/about' },
    { label: 'TV', href: '/portfolio' },
    { label: 'AIGC学院', href: '/academy' },
    { label: '联系我们', href: '/contact' },
  ],
  headerMenuItems: [
    { label: 'TV', href: '/portfolio' },
    { label: 'AIGC', href: '/academy' },
    { label: '学员', href: '/team' },
    { label: '联系我们', href: '/contact' },
  ],
  footerColumns: [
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
  ],
  footerSlogan: '让 AI 进入真实业务现场',
};

const DEFAULT_HOME_CONTENT: HomeContentDraft = {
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
  businessesSection: {
    title: '四项核心业务，指向同一个结果：',
    accent: 'AI 真正进入交付。',
    description:
      '从系统、影像到组织能力与知识体系，浮光AIGC以一致的专业标准推进实施。',
  },
  featuredCases: {
    label: '真实交付',
    title: '用案例证明落地。',
    actionLabel: '查看全部案例',
  },
  feedback: {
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
  },
  learning: {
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
  },
};

function stringOr(value: unknown, fallback: string) {
  return typeof value === 'string' ? value : fallback;
}

function nullableStringOr(value: unknown, fallback: string | null = null) {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function numberOr(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isInteger(value)
    ? value
    : fallback;
}

function normalizeAction(input: unknown, fallback: SiteContentAction) {
  const value = record(input);
  return {
    label: stringOr(value.label, fallback.label),
    href: stringOr(value.href, fallback.href),
  };
}

function normalizeNavLinks(input: unknown, fallback: SiteContentNavLink[]) {
  if (!Array.isArray(input)) return fallback;
  return input.map((item, index) => {
    const link = record(item);
    const linkFallback = fallback[index] ?? {
      label: `链接 ${index + 1}`,
      href: '/',
    };
    return {
      label: stringOr(link.label, linkFallback.label),
      href: stringOr(link.href, linkFallback.href),
    };
  });
}

export function normalizeSiteConfigDraft(input: unknown): SiteConfigDraft {
  const value = record(input);
  const services = Array.isArray(value.inquiryServices)
    ? value.inquiryServices.map((item, index) => {
        const service = record(item);
        const fallback = DEFAULT_SITE_CONFIG.inquiryServices[index] ?? {
          id: `service-${index + 1}`,
          label: '留言服务',
          sortOrder: index,
        };
        return {
          id: stringOr(service.id, fallback.id),
          label: stringOr(service.label, fallback.label),
          sortOrder: numberOr(service.sortOrder, fallback.sortOrder),
        };
      })
    : DEFAULT_SITE_CONFIG.inquiryServices;
  const navItems = normalizeNavLinks(
    value.navItems,
    DEFAULT_SITE_CONFIG.navItems
  );
  const footerColumns = Array.isArray(value.footerColumns)
    ? value.footerColumns.map((item, index) => {
        const column = record(item);
        const fallback = DEFAULT_SITE_CONFIG.footerColumns[index] ?? {
          title: `栏目 ${index + 1}`,
          links: [],
        };
        return {
          title: stringOr(column.title, fallback.title),
          links: normalizeNavLinks(column.links, fallback.links),
        };
      })
    : DEFAULT_SITE_CONFIG.footerColumns;
  return {
    brandName: stringOr(value.brandName, DEFAULT_SITE_CONFIG.brandName),
    logoImageAssetId: nullableStringOr(value.logoImageAssetId),
    learningOnlineCount: numberOr(
      value.learningOnlineCount,
      DEFAULT_SITE_CONFIG.learningOnlineCount
    ),
    learningActiveCount: numberOr(
      value.learningActiveCount,
      DEFAULT_SITE_CONFIG.learningActiveCount
    ),
    contactEmail: stringOr(
      value.contactEmail,
      DEFAULT_SITE_CONFIG.contactEmail
    ),
    contactPhone: nullableStringOr(value.contactPhone),
    address: nullableStringOr(value.address),
    footerText: stringOr(value.footerText, DEFAULT_SITE_CONFIG.footerText),
    icpNumber: nullableStringOr(value.icpNumber),
    icpUrl: nullableStringOr(value.icpUrl),
    inquiryServices:
      services.length > 0 ? services : DEFAULT_SITE_CONFIG.inquiryServices,
    navItems: navItems.length > 0 ? navItems : DEFAULT_SITE_CONFIG.navItems,
    headerMenuItems: normalizeNavLinks(
      value.headerMenuItems,
      DEFAULT_SITE_CONFIG.headerMenuItems
    ),
    footerColumns,
    footerSlogan: stringOr(
      value.footerSlogan,
      DEFAULT_SITE_CONFIG.footerSlogan
    ),
  };
}

export function normalizeHomeContentDraft(input: unknown): HomeContentDraft {
  const value = record(input);
  const hero = record(value.hero);
  const company = record(value.company);
  const faq = record(value.faq);
  const cta = record(value.cta);
  const defaultHero = DEFAULT_HOME_CONTENT.hero;
  const defaultCompany = DEFAULT_HOME_CONTENT.company;
  const defaultFaq = DEFAULT_HOME_CONTENT.faq;
  const defaultCta = DEFAULT_HOME_CONTENT.cta;
  const actions = (key: 'primaryAction' | 'secondaryAction') =>
    normalizeAction(hero[key], defaultHero[key]);
  const principles = Array.isArray(company.principles)
    ? company.principles.map((item, index) => {
        const principle = record(item);
        const fallback = DEFAULT_HOME_CONTENT.company.principles[index] ?? {
          id: `principle-${index + 1}`,
          title: '原则',
          description: '说明',
          sortOrder: index,
        };
        return {
          id: stringOr(principle.id, fallback.id),
          title: stringOr(principle.title, fallback.title),
          description: stringOr(principle.description, fallback.description),
          sortOrder: numberOr(principle.sortOrder, fallback.sortOrder),
        };
      })
    : defaultCompany.principles;
  const businesses = Array.isArray(value.businesses)
    ? value.businesses.map((item, index) => {
        const business = record(item);
        const fallback = DEFAULT_HOME_CONTENT.businesses[index] ?? {
          id: `business-${index + 1}`,
          title: '业务服务',
          description: '说明',
          detail: '服务细节',
          href: '/portfolio',
          actionLabel: '查看案例',
          sortOrder: index,
        };
        return {
          id: stringOr(business.id, fallback.id),
          title: stringOr(business.title, fallback.title),
          description: stringOr(business.description, fallback.description),
          detail: stringOr(business.detail, fallback.detail),
          href: stringOr(business.href, fallback.href),
          actionLabel: stringOr(business.actionLabel, fallback.actionLabel),
          sortOrder: numberOr(business.sortOrder, fallback.sortOrder),
        };
      })
    : DEFAULT_HOME_CONTENT.businesses;
  const faqItems = Array.isArray(faq.items)
    ? faq.items.map((item, index) => {
        const faqItem = record(item);
        const fallback = defaultFaq.items[index] ?? {
          id: `faq-${index + 1}`,
          question: '合作问题',
          answer: '回答',
          sortOrder: index,
        };
        return {
          id: stringOr(faqItem.id, fallback.id),
          question: stringOr(faqItem.question, fallback.question),
          answer: stringOr(faqItem.answer, fallback.answer),
          sortOrder: numberOr(faqItem.sortOrder, fallback.sortOrder),
        };
      })
    : defaultFaq.items;
  const notes = Array.isArray(cta.notes)
    ? cta.notes.filter((item): item is string => typeof item === 'string')
    : defaultCta.notes;
  const businessesSection = record(value.businessesSection);
  const featuredCases = record(value.featuredCases);
  const feedback = record(value.feedback);
  const learning = record(value.learning);
  const defaultBusinessesSection = DEFAULT_HOME_CONTENT.businessesSection;
  const defaultFeaturedCases = DEFAULT_HOME_CONTENT.featuredCases;
  const defaultFeedback = DEFAULT_HOME_CONTENT.feedback;
  const defaultLearning = DEFAULT_HOME_CONTENT.learning;
  const feedbackItems = Array.isArray(feedback.items)
    ? feedback.items.map((item, index) => {
        const feedbackItem = record(item);
        const fallback = defaultFeedback.items[index] ?? {
          id: `feedback-${index + 1}`,
          quote: '评价内容',
          author: '合作方（匿名）',
          project: '合作项目',
          sortOrder: index,
        };
        return {
          id: stringOr(feedbackItem.id, fallback.id),
          quote: stringOr(feedbackItem.quote, fallback.quote),
          author: stringOr(feedbackItem.author, fallback.author),
          project: stringOr(feedbackItem.project, fallback.project),
          sortOrder: numberOr(feedbackItem.sortOrder, fallback.sortOrder),
        };
      })
    : defaultFeedback.items;
  return {
    hero: {
      eyebrow: stringOr(hero.eyebrow, defaultHero.eyebrow),
      positioning: stringOr(hero.positioning, defaultHero.positioning),
      title: stringOr(hero.title, defaultHero.title),
      accent: stringOr(hero.accent, defaultHero.accent),
      outline: stringOr(hero.outline, defaultHero.outline),
      description: stringOr(hero.description, defaultHero.description),
      primaryAction: actions('primaryAction'),
      secondaryAction: actions('secondaryAction'),
      note: stringOr(hero.note, defaultHero.note),
      imageAssetId: nullableStringOr(hero.imageAssetId),
    },
    company: {
      label: stringOr(company.label, defaultCompany.label),
      title: stringOr(company.title, defaultCompany.title),
      description: stringOr(company.description, defaultCompany.description),
      principles:
        principles.length > 0 ? principles : defaultCompany.principles,
    },
    businesses:
      businesses.length > 0 ? businesses : DEFAULT_HOME_CONTENT.businesses,
    faq: {
      label: stringOr(faq.label, defaultFaq.label),
      title: stringOr(faq.title, defaultFaq.title),
      description: stringOr(faq.description, defaultFaq.description),
      items: faqItems,
    },
    cta: {
      label: stringOr(cta.label, defaultCta.label),
      title: stringOr(cta.title, defaultCta.title),
      description: stringOr(cta.description, defaultCta.description),
      action: normalizeAction(cta.action, defaultCta.action),
      notes,
    },
    businessesSection: {
      title: stringOr(businessesSection.title, defaultBusinessesSection.title),
      accent: stringOr(
        businessesSection.accent,
        defaultBusinessesSection.accent
      ),
      description: stringOr(
        businessesSection.description,
        defaultBusinessesSection.description
      ),
    },
    featuredCases: {
      label: stringOr(featuredCases.label, defaultFeaturedCases.label),
      title: stringOr(featuredCases.title, defaultFeaturedCases.title),
      actionLabel: stringOr(
        featuredCases.actionLabel,
        defaultFeaturedCases.actionLabel
      ),
    },
    feedback: {
      label: stringOr(feedback.label, defaultFeedback.label),
      title: stringOr(feedback.title, defaultFeedback.title),
      accent: stringOr(feedback.accent, defaultFeedback.accent),
      description: stringOr(feedback.description, defaultFeedback.description),
      badge: stringOr(feedback.badge, defaultFeedback.badge),
      highlight: stringOr(feedback.highlight, defaultFeedback.highlight),
      items: feedbackItems.length > 0 ? feedbackItems : defaultFeedback.items,
    },
    learning: {
      title: stringOr(learning.title, defaultLearning.title),
      description: stringOr(learning.description, defaultLearning.description),
      liveLabel: stringOr(learning.liveLabel, defaultLearning.liveLabel),
      activeLabel: stringOr(learning.activeLabel, defaultLearning.activeLabel),
      onlineLabel: stringOr(learning.onlineLabel, defaultLearning.onlineLabel),
      shareLabel: stringOr(learning.shareLabel, defaultLearning.shareLabel),
      browsingLabel: stringOr(
        learning.browsingLabel,
        defaultLearning.browsingLabel
      ),
      signalTitle: stringOr(learning.signalTitle, defaultLearning.signalTitle),
      signalDescription: stringOr(
        learning.signalDescription,
        defaultLearning.signalDescription
      ),
      compositionTitle: stringOr(
        learning.compositionTitle,
        defaultLearning.compositionTitle
      ),
      compositionDescription: stringOr(
        learning.compositionDescription,
        defaultLearning.compositionDescription
      ),
    },
  };
}
