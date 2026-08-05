import { z } from 'zod';

import { sortOrderInputSchema } from './-content-editing-validation';
import type { AdminTeamMember } from './-team-types';
import type { DashboardForm } from './courses/-course-detail-shared';

export const PAGE_SIZE = 10;
export type IsActiveFilter = 'all' | 'active' | 'inactive';

export interface TeamForm {
  name: string;
  role: string;
  location: string;
  experience: string;
  education: string;
  honors: string;
  bio: string;
  experienceItems: string[];
  portraitImageAssetId: string;
  portfolioCaseIds: string[];
  sortOrder: string;
}

export const teamSchema = z.object({
  name: z.string().trim().min(1, '姓名不能为空').max(200),
  role: z.string().trim().min(1, '职位不能为空').max(200),
  location: z.string().max(200),
  experience: z.string().max(5000),
  education: z.string().max(5000),
  honors: z.string().max(5000),
  bio: z.string().max(5000),
  experienceItems: z.array(z.string().max(1000)).max(20),
  portraitImageAssetId: z.string().max(128),
  portfolioCaseIds: z.array(z.string().min(1).max(128)).max(20),
  sortOrder: sortOrderInputSchema,
});

export type TeamMemberForm = DashboardForm<TeamForm, typeof teamSchema>;

export const emptyForm: TeamForm = {
  name: '',
  role: '',
  location: '',
  experience: '',
  education: '',
  honors: '',
  bio: '',
  experienceItems: [],
  portraitImageAssetId: '',
  portfolioCaseIds: [],
  sortOrder: '0',
};

export function toFormValue(item: AdminTeamMember): TeamForm {
  return {
    name: item.name,
    role: item.role,
    location: item.location,
    experience: item.experience,
    education: item.education,
    honors: item.honors,
    bio: item.bio,
    experienceItems: item.experienceItems,
    portraitImageAssetId: item.portraitImageAssetId ?? '',
    portfolioCaseIds: item.portfolioCaseIds,
    sortOrder: String(item.sortOrder),
  };
}

export function toRequestValue(value: TeamForm, isActive: boolean) {
  return {
    name: value.name.trim(),
    role: value.role.trim(),
    location: value.location.trim(),
    experience: value.experience.trim(),
    education: value.education.trim(),
    honors: value.honors.trim(),
    bio: value.bio.trim(),
    experienceItems: nonEmptyText(value.experienceItems),
    portraitImageAssetId: value.portraitImageAssetId.trim() || null,
    portfolioCaseIds: [...new Set(value.portfolioCaseIds)],
    sortOrder: Number(value.sortOrder),
    isActive,
  };
}

export function withoutIndex<T>(values: T[], index: number) {
  return values.slice(0, index).concat(values.slice(index + 1));
}

export function nonEmptyText(values: string[]) {
  return values.reduce<string[]>((result, value) => {
    const trimmed = value.trim();
    if (trimmed) result.push(trimmed);
    return result;
  }, []);
}
