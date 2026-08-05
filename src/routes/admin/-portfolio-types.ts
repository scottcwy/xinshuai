import { z } from 'zod';

import { AdminDetailValidationError } from './-admin-edit-state';
import { PORTFOLIO_CATEGORIES } from './-content-editing-validation';

export interface AdminPortfolioSection {
  title: string;
  body?: string;
  items?: string[];
}

export interface AdminPortfolioCase {
  id: string;
  category: string;
  classification: string;
  title: string;
  client: string;
  completedMonth: string;
  lead: string;
  coverImageAssetId: string | null;
  videoAssetId: string | null;
  overview: string;
  sections: AdminPortfolioSection[];
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const adminPortfolioCaseSchema = z.object({
  id: z.string().min(1),
  category: z.enum(PORTFOLIO_CATEGORIES),
  classification: z.string(),
  title: z.string(),
  client: z.string(),
  completedMonth: z.string(),
  lead: z.string(),
  coverImageAssetId: z.string().nullable(),
  videoAssetId: z.string().nullable(),
  overview: z.string(),
  sections: z.array(
    z.object({
      title: z.string(),
      body: z.string().optional(),
      items: z.array(z.string()).optional(),
    })
  ),
  sortOrder: z.number().int().min(0).max(100000),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export function parseAdminPortfolioCase(input: unknown): AdminPortfolioCase {
  const result = adminPortfolioCaseSchema.safeParse(input);
  if (!result.success) {
    throw new AdminDetailValidationError('案例详情数据格式无效');
  }
  return result.data;
}
