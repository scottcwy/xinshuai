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
    (v) =>
      (v.startsWith('/') && !v.startsWith('//')) || v.startsWith('https://'),
    {
      message: 'href 必须为站内路径或以 https 开头的完整 URL',
    }
  );

const serviceId = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[a-z0-9-]+$/);

const imageAssetId = z.string().min(1).max(128).nullable();

const shortText = z.string().min(1).max(200);

const descriptionText = z.string().min(1).max(2000);

const faqAnswerText = z.string().min(1).max(5000);

const actionLabel = z.string().min(1).max(200);

// ── site-config schema ─────────────────────────────────────────────

const inquiryServiceSchema = z.object({
  id: serviceId,
  label: z.string().min(1).max(100),
  sortOrder: z.number().int().min(0).max(100000),
});

const siteConfigSchema = z
  .object({
    brandName: z.string().min(1).max(200),
    logoImageAssetId: imageAssetId,
    contactEmail: z.string().min(1).max(254).email(),
    contactPhone: z.string().max(50).nullable(),
    address: z.string().max(500).nullable(),
    footerText: z.string().min(1).max(200),
    icpNumber: z.string().max(100).nullable(),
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

const actionSchema = z.object({
  label: actionLabel,
  href: safeHref,
});

const heroSchema = z.object({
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
});

const principleSchema = z.object({
  id: serviceId,
  title: shortText,
  description: descriptionText,
  sortOrder: z.number().int().min(0).max(100000),
});

const companySchema = z.object({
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
});

const businessSchema = z.object({
  id: serviceId,
  title: shortText,
  description: descriptionText,
  detail: shortText,
  href: safeHref,
  actionLabel,
  sortOrder: z.number().int().min(0).max(100000),
});

const faqItemSchema = z.object({
  id: serviceId,
  question: shortText,
  answer: faqAnswerText,
  sortOrder: z.number().int().min(0).max(100000),
});

const faqSchema = z.object({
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
});

const ctaSchema = z.object({
  label: shortText,
  title: shortText,
  description: descriptionText,
  action: actionSchema,
  notes: z.array(z.string().min(1).max(200)).max(6),
});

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
