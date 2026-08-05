import { z } from 'zod';

import { AdminDetailValidationError } from './-admin-edit-state';

export interface AdminBrand {
  id: string;
  name: string;
  logoImageAssetId: string | null;
  websiteUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const adminBrandSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  logoImageAssetId: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  sortOrder: z.number().int().min(0).max(100000),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export function parseAdminBrand(input: unknown): AdminBrand {
  const result = adminBrandSchema.safeParse(input);
  if (!result.success) {
    throw new AdminDetailValidationError('品牌详情数据格式无效');
  }
  return result.data;
}
