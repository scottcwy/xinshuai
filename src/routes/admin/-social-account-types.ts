import { z } from 'zod';

import { AdminDetailValidationError } from './-admin-edit-state';

export interface AdminSocialAccount {
  id: string;
  name: string;
  logoImageAssetId: string | null;
  url: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const adminSocialAccountSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  logoImageAssetId: z.string().nullable(),
  url: z.string().nullable(),
  sortOrder: z.number().int().min(0).max(100000),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export function parseAdminSocialAccount(input: unknown): AdminSocialAccount {
  const result = adminSocialAccountSchema.safeParse(input);
  if (!result.success) {
    throw new AdminDetailValidationError('社交账号详情数据格式无效');
  }
  return result.data;
}
