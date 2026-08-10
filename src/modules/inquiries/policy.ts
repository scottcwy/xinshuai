import { z } from 'zod';

type InquiryError = Error & { code: string };

function inquiryError(code: string, message: string): InquiryError {
  const error = new Error(message) as InquiryError;
  error.code = code;
  return error;
}

const safeText = (max: number, required = false) =>
  z
    .string()
    .trim()
    .min(required ? 1 : 0)
    .max(max)
    .refine(
      (value) =>
        !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value) &&
        !/<[^>]*>/.test(value),
      '留言不得包含控制字符或 HTML 标签'
    );

const inquirySchema = z
  .object({
    email: z.string().trim().min(3).max(254).email(),
    name: safeText(100, true),
    company: safeText(200),
    service: safeText(50, true),
    budget: safeText(100),
    message: safeText(10_000),
    website: z.string().trim().max(200).optional(),
  })
  .strict();

export type InquiryInput = z.infer<typeof inquirySchema>;

export function parseInquiryInput(value: unknown): InquiryInput {
  const result = inquirySchema.safeParse(value);
  if (!result.success) {
    throw inquiryError('INQUIRY_INVALID', '留言字段无效');
  }
  // Honeypot: a non-empty website means an automated submission.
  // Reject before any persistence so bots never write an inquiry.
  if (result.data.website) {
    throw inquiryError('INQUIRY_INVALID', '留言字段无效');
  }
  return result.data;
}

export function parseInquiryBoolean(value: string | null, field: string) {
  if (value === null) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw inquiryError('INQUIRY_INVALID', `${field} 参数无效`);
}

export function parseInquiryDate(value: string | null, field: string) {
  if (!value?.trim()) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw inquiryError('INQUIRY_INVALID', `${field} 必须是有效 ISO 8601 时间`);
  }
  return date;
}

export function normalizeInquiryEmail(value: string) {
  return value.trim().toLowerCase();
}

export function normalizeInquiryDedupeInput(input: InquiryInput) {
  return [
    normalizeInquiryEmail(input.email),
    input.service.trim().toLowerCase(),
    input.message.trim(),
  ].join('\n');
}

export function messagePreview(value: string) {
  return value.slice(0, 200);
}
