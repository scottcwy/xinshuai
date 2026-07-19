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

// ── site-config schema ─────────────────────────────────────────────

const inquiryServiceSchema = z
  .object({
    id: serviceId,
    label: contentText.min(1).max(100),
    sortOrder: z.number().int().min(0).max(100000),
  })
  .strict();

const siteConfigSchema = z
  .object({
    brandName: shortText,
    logoImageAssetId: imageAssetId,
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
  contactEmail: 'hello@staraigc.cn',
  contactPhone: null,
  address: null,
  footerText: '浮光AIGC',
  icpNumber: null,
  icpUrl: null,
  inquiryServices: [
    { id: 'ai-workflow', label: '企业 AI 工作流', sortOrder: 0 },
  ],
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

export function parseStoredSiteContentForKey(
  key: string,
  value: string
): Record<string, unknown> {
  assertSiteContentKey(key);
  try {
    return parseSiteContentForKey(key, JSON.parse(value)) as Record<
      string,
      unknown
    >;
  } catch (error) {
    if ((error as { code?: string })?.code === 'INVALID_CONTENT_KEY') {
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
