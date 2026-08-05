import { z } from 'zod';

import { AdminDetailValidationError } from './-admin-edit-state';

export interface AdminTeamMember {
  id: string;
  name: string;
  role: string;
  location: string;
  experience: string;
  education: string;
  honors: string;
  bio: string;
  experienceItems: string[];
  portraitImageAssetId: string | null;
  portfolioCaseIds: string[];
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const adminTeamMemberSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  role: z.string(),
  location: z.string(),
  experience: z.string(),
  education: z.string(),
  honors: z.string(),
  bio: z.string(),
  experienceItems: z.array(z.string()),
  portraitImageAssetId: z.string().nullable(),
  portfolioCaseIds: z.array(z.string()),
  sortOrder: z.number().int().min(0).max(100000),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export function parseAdminTeamMember(input: unknown): AdminTeamMember {
  const result = adminTeamMemberSchema.safeParse(input);
  if (!result.success) {
    throw new AdminDetailValidationError('团队成员详情数据格式无效');
  }
  return result.data;
}
