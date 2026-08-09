import { z } from 'zod';

export type PublicContentError = Error & { code: string };

function publicContentError(code: string, message: string): PublicContentError {
  const error = new Error(message) as PublicContentError;
  error.code = code;
  return error;
}

const controlOrHtml = (value: string) =>
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value) &&
  !/<[^>]*>/.test(value);

function text(max: number, required = true) {
  return z
    .string()
    .trim()
    .min(required ? 1 : 0)
    .max(max)
    .refine(controlOrHtml, '文本不得包含控制字符或 HTML 标签');
}

const notPlaceholderOverview = (value: string) => {
  const trimmed = value.trim();
  return (
    trimmed === '' ||
    (!/^[\d\s]+$/.test(trimmed) &&
      !/^(todo|tbd|test|xxx|lorem ipsum|占位|测试|待补充|待定)$/i.test(trimmed))
  );
};

const overview = text(5000, false).refine(
  notPlaceholderOverview,
  '概述不得为纯数字或占位符文本'
);

const assetId = z.string().trim().min(1).max(128).nullable();
const httpsUrl = z.union([
  z
    .string()
    .trim()
    .max(2048)
    .refine((value) => value === '' || isHttpsUrl(value), '链接必须为 HTTPS'),
  z.null(),
]);
const optionalHttpsUrl = httpsUrl.default(null);

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

const sortOrder = z.number().int().min(0).max(100000);

const section = z
  .object({
    title: text(200),
    body: text(5000, false).optional(),
    items: z.array(text(1000)).max(20).optional(),
  })
  .strict();

const portfolioFields = {
  category: z.enum(['AI 工作流', '商业影像', 'AIGC 培训']),
  classification: text(100),
  title: text(200),
  client: text(200, false),
  completedMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  lead: text(200, false),
  coverImageAssetId: assetId.default(null),
  videoAssetId: assetId.default(null),
  overview,
  sections: z.array(section).max(20).default([]),
  sortOrder,
  isActive: z.boolean().default(false),
};

const teamFields = {
  name: text(200),
  role: text(200),
  location: text(200, false),
  experience: text(5000, false),
  education: text(5000, false),
  honors: text(5000, false),
  bio: text(5000, false),
  experienceItems: z.array(text(1000)).max(20).default([]),
  portraitImageAssetId: assetId.default(null),
  portfolioCaseIds: z
    .array(z.string().trim().min(1).max(128))
    .max(20)
    .default([]),
  sortOrder,
  isActive: z.boolean().default(false),
};

const brandFields = {
  name: text(200),
  logoImageAssetId: assetId.default(null),
  websiteUrl: optionalHttpsUrl,
  sortOrder,
  isActive: z.boolean().default(false),
};

const socialAccountFields = {
  name: text(200),
  logoImageAssetId: assetId.default(null),
  url: optionalHttpsUrl,
  sortOrder,
  isActive: z.boolean().default(false),
};

const portfolioCreateSchema = z.object(portfolioFields).strict();
const teamCreateSchema = z.object(teamFields).strict();
const brandCreateSchema = z.object(brandFields).strict();
const socialAccountCreateSchema = z.object(socialAccountFields).strict();

function parse<T>(schema: z.ZodType<T>, value: unknown, code: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw publicContentError(code, '公开内容字段无效');
  }
  return result.data;
}

const portfolioPatchSchema = portfolioCreateSchema
  .omit({
    coverImageAssetId: true,
    videoAssetId: true,
    sections: true,
    isActive: true,
  })
  .partial()
  .extend({
    coverImageAssetId: assetId.optional(),
    videoAssetId: assetId.optional(),
    sections: z.array(section).max(20).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

const teamPatchSchema = teamCreateSchema
  .omit({
    portraitImageAssetId: true,
    experienceItems: true,
    portfolioCaseIds: true,
    isActive: true,
  })
  .partial()
  .extend({
    portraitImageAssetId: assetId.optional(),
    experienceItems: z.array(text(1000)).max(20).optional(),
    portfolioCaseIds: z
      .array(z.string().trim().min(1).max(128))
      .max(20)
      .optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

const brandPatchSchema = brandCreateSchema
  .omit({
    logoImageAssetId: true,
    websiteUrl: true,
    isActive: true,
  })
  .partial()
  .extend({
    logoImageAssetId: assetId.optional(),
    websiteUrl: httpsUrl.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

const socialAccountPatchSchema = socialAccountCreateSchema
  .omit({
    logoImageAssetId: true,
    url: true,
    isActive: true,
  })
  .partial()
  .extend({
    logoImageAssetId: assetId.optional(),
    url: httpsUrl.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export function parsePortfolioCreate(value: unknown) {
  return parse(portfolioCreateSchema, value, 'PORTFOLIO_INVALID');
}

export function parsePortfolioPatch(value: unknown) {
  return parse(portfolioPatchSchema, value, 'PORTFOLIO_INVALID');
}

export function parseTeamCreate(value: unknown) {
  return parse(teamCreateSchema, value, 'TEAM_MEMBER_INVALID');
}

export function parseTeamPatch(value: unknown) {
  return parse(teamPatchSchema, value, 'TEAM_MEMBER_INVALID');
}

export function parseBrandCreate(value: unknown) {
  return parse(brandCreateSchema, value, 'BRAND_INVALID');
}

export function parseBrandPatch(value: unknown) {
  return parse(brandPatchSchema, value, 'BRAND_INVALID');
}

export function parseSocialAccountCreate(value: unknown) {
  return parse(socialAccountCreateSchema, value, 'SOCIAL_ACCOUNT_INVALID');
}

export function parseSocialAccountPatch(value: unknown) {
  return parse(socialAccountPatchSchema, value, 'SOCIAL_ACCOUNT_INVALID');
}

export function parseBooleanFilter(value: string | null, code: string) {
  if (value === null) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw publicContentError(code, 'isActive 参数无效');
}

export function parseCategory(value: string | null) {
  if (value === null || value.trim() === '') return undefined;
  const categories = ['AI 工作流', '商业影像', 'AIGC 培训'] as const;
  if (!categories.includes(value as (typeof categories)[number])) {
    throw publicContentError('PORTFOLIO_INVALID', '案例分类无效');
  }
  return value as (typeof categories)[number];
}

export function parseSections(value: string) {
  try {
    const parsed = JSON.parse(value);
    const result = z.array(section).max(20).safeParse(parsed);
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

export function parseExperienceItems(value: string) {
  try {
    const parsed = JSON.parse(value);
    const result = z.array(text(1000)).max(20).safeParse(parsed);
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

export function assertUniqueIds(ids: readonly string[], code: string) {
  if (new Set(ids).size !== ids.length) {
    throw publicContentError(code, '关联 ID 不得重复');
  }
}
