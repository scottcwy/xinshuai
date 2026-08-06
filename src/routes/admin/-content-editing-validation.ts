import { z } from 'zod';

export const PORTFOLIO_CATEGORIES = [
  'AI 工作流',
  '商业影像',
  'AIGC 培训',
] as const;

export const sortOrderInputSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, '排序必须是非负整数')
  .refine((value) => Number(value) <= 100000, '排序最大为 100000');
