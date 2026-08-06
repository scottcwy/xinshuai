import { z } from 'zod';

import {
  PORTFOLIO_CATEGORIES,
  sortOrderInputSchema,
} from './-content-editing-validation';
import type { AdminPortfolioCase } from './-portfolio-types';
import type { DashboardForm } from './courses/-course-detail-shared';

export const PAGE_SIZE = 10;
export const CATEGORIES = PORTFOLIO_CATEGORIES;
export type PortfolioCategory = (typeof CATEGORIES)[number];
export type IsActiveFilter = 'all' | 'active' | 'inactive';

export interface PortfolioFormSection {
  title: string;
  body: string;
  items: string[];
}

export interface PortfolioForm {
  category: PortfolioCategory;
  classification: string;
  title: string;
  client: string;
  completedMonth: string;
  lead: string;
  coverImageAssetId: string;
  videoAssetId: string;
  overview: string;
  sections: PortfolioFormSection[];
  sortOrder: string;
}

export const portfolioSchema = z.object({
  category: z.enum(CATEGORIES),
  classification: z.string().trim().min(1, '项目分类不能为空').max(100),
  title: z.string().trim().min(1, '案例标题不能为空').max(200),
  client: z.string().max(200),
  completedMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, '请输入 YYYY-MM'),
  lead: z.string().max(200),
  coverImageAssetId: z.string().max(128),
  videoAssetId: z.string().max(128),
  overview: z.string().max(5000),
  sections: z
    .array(
      z.object({
        title: z.string().trim().min(1, '区块标题不能为空').max(200),
        body: z.string().max(5000),
        items: z.array(z.string().max(1000)).max(20),
      })
    )
    .max(20),
  sortOrder: sortOrderInputSchema,
});

export type PortfolioCaseForm = DashboardForm<
  PortfolioForm,
  typeof portfolioSchema
>;

export const emptyForm: PortfolioForm = {
  category: CATEGORIES[0],
  classification: '',
  title: '',
  client: '',
  completedMonth: '',
  lead: '',
  coverImageAssetId: '',
  videoAssetId: '',
  overview: '',
  sections: [],
  sortOrder: '0',
};

export function toFormValue(item: AdminPortfolioCase): PortfolioForm {
  return {
    category: item.category as PortfolioCategory,
    classification: item.classification,
    title: item.title,
    client: item.client,
    completedMonth: item.completedMonth,
    lead: item.lead,
    coverImageAssetId: item.coverImageAssetId ?? '',
    videoAssetId: item.videoAssetId ?? '',
    overview: item.overview,
    sections: item.sections.map((section) => ({
      title: section.title,
      body: section.body ?? '',
      items: section.items ?? [],
    })),
    sortOrder: String(item.sortOrder),
  };
}

export function toRequestValue(value: PortfolioForm, isActive: boolean) {
  return {
    category: value.category,
    classification: value.classification.trim(),
    title: value.title.trim(),
    client: value.client.trim(),
    completedMonth: value.completedMonth.trim(),
    lead: value.lead.trim(),
    coverImageAssetId: value.coverImageAssetId.trim() || null,
    videoAssetId: value.videoAssetId.trim() || null,
    overview: value.overview.trim(),
    sections: value.sections.map((section) => ({
      title: section.title.trim(),
      ...(section.body.trim() ? { body: section.body.trim() } : {}),
      ...(section.items.length > 0
        ? { items: nonEmptyText(section.items) }
        : {}),
    })),
    sortOrder: Number(value.sortOrder),
    isActive,
  };
}

export function sectionWithDefaults(section?: Partial<PortfolioFormSection>) {
  return {
    title: section?.title ?? '',
    body: section?.body ?? '',
    items: section?.items ?? [],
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
