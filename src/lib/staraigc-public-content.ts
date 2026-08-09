import { useQuery } from '@tanstack/react-query';

import {
  apiGet,
  apiPost,
  fetchAllPages,
  type PageResult,
} from '@/lib/api-client';

export interface PublicImage {
  id: string;
  url: string;
}

export interface PublicNavLink {
  label: string;
  href: string;
}

export interface PublicSiteConfig {
  brandName: string;
  logoImage: PublicImage | null;
  learningOnlineCount: number;
  learningActiveCount: number;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  footerText: string;
  icpNumber: string | null;
  icpUrl: string | null;
  inquiryServices: { id: string; label: string; sortOrder: number }[];
  navItems: PublicNavLink[];
  headerMenuItems: PublicNavLink[];
  footerColumns: { title: string; links: PublicNavLink[] }[];
  footerSlogan: string;
}

export interface PublicAction {
  label: string;
  href: string;
}

export interface PublicHomeContent {
  hero: {
    eyebrow: string;
    positioning: string;
    title: string;
    accent: string;
    outline: string;
    description: string;
    primaryAction: PublicAction;
    secondaryAction: PublicAction;
    note: string;
    image: PublicImage | null;
  };
  company: {
    label: string;
    title: string;
    description: string;
    principles: {
      id: string;
      title: string;
      description: string;
      sortOrder: number;
    }[];
  };
  businesses: {
    id: string;
    title: string;
    description: string;
    detail: string;
    href: string;
    actionLabel: string;
    sortOrder: number;
  }[];
  faq: HomeContentFaq;
  cta: {
    label: string;
    title: string;
    description: string;
    action: PublicAction;
    notes: string[];
  };
  businessesSection: {
    title: string;
    accent: string;
    description: string;
  };
  featuredCases: {
    label: string;
    title: string;
    actionLabel: string;
  };
  feedback: {
    label: string;
    title: string;
    accent: string;
    description: string;
    badge: string;
    highlight: string;
    items: {
      id: string;
      quote: string;
      author: string;
      project: string;
      sortOrder: number;
    }[];
  };
  learning: {
    title: string;
    description: string;
    liveLabel: string;
    activeLabel: string;
    onlineLabel: string;
    shareLabel: string;
    browsingLabel: string;
    signalTitle: string;
    signalDescription: string;
    compositionTitle: string;
    compositionDescription: string;
  };
}

export interface HomeContentFaq {
  label: string;
  title: string;
  description: string;
  items: {
    id: string;
    question: string;
    answer: string;
    sortOrder: number;
  }[];
}

export interface PublicPortfolioCase {
  id: string;
  category: string;
  classification: string;
  title: string;
  client: string;
  completedMonth: string;
  lead: string;
  coverImage: PublicImage | null;
  overview: string;
  sortOrder: number;
}

export interface PublicPortfolioCaseDetail extends PublicPortfolioCase {
  hasVideo: boolean;
  sections: { title: string; body?: string; items?: string[] }[];
}

export interface PublicPortfolioPlayback {
  playbackToken: string;
  manifestUrl: string;
  expiresAt: string;
}

export interface PublicTeamMember {
  id: string;
  name: string;
  role: string;
  location: string;
  experience: string;
  education: string;
  honors: string;
  bio: string;
  experienceItems: string[];
  portraitImage: PublicImage | null;
  portfolioCases: {
    id: string;
    title: string;
    category: string;
    coverImage: PublicImage | null;
    sortOrder: number;
  }[];
  sortOrder: number;
}

export interface PublicBrand {
  id: string;
  name: string;
  logoImage: PublicImage | null;
  websiteUrl: string | null;
  sortOrder: number;
}

export interface PublicSocialAccount {
  id: string;
  name: string;
  logoImage: PublicImage | null;
  url: string | null;
  sortOrder: number;
}

interface PublishedContent<T> {
  key: string;
  schemaVersion: number;
  version: number;
  publishedAt: string;
  content: T;
}

export const PUBLIC_CONTENT_QUERY_OPTIONS = {
  staleTime: 60_000,
  gcTime: 10 * 60_000,
} as const;

const allPages = <T>(endpoint: string) =>
  fetchAllPages<T>(
    (page, pageSize) =>
      apiGet<PageResult<T>>(`${endpoint}?page=${page}&pageSize=${pageSize}`),
    100
  ).then((result) => result.items);

const bySortOrder = <T extends { sortOrder: number }>(items: T[]) =>
  [...items].sort((left, right) => left.sortOrder - right.sortOrder);

function normalizeHomeContent(content: PublicHomeContent): PublicHomeContent {
  return {
    ...content,
    company: {
      ...content.company,
      principles: bySortOrder(content.company.principles),
    },
    businesses: bySortOrder(content.businesses),
    faq: {
      ...content.faq,
      items: bySortOrder(content.faq.items),
    },
    feedback: {
      ...content.feedback,
      items: bySortOrder(content.feedback.items),
    },
  };
}

export const usePublicHomeContent = () =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-home-content'],
    queryFn: () =>
      apiGet<PublishedContent<PublicHomeContent>>(
        '/api/public/home-content'
      ).then((result) => normalizeHomeContent(result.content)),
  });

export const usePublicSiteConfig = () =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-site-config'],
    queryFn: () =>
      apiGet<PublishedContent<PublicSiteConfig>>(
        '/api/public/site-config'
      ).then((result) => result.content),
  });

export const usePublicPortfolio = () =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-portfolio'],
    queryFn: () => allPages<PublicPortfolioCase>('/api/public/portfolio'),
  });

export const usePublicPortfolioDetail = (caseId: string) =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-portfolio', caseId],
    queryFn: () =>
      apiGet<PublicPortfolioCaseDetail>(`/api/public/portfolio/${caseId}`),
  });

export const requestPublicPortfolioPlayback = (caseId: string) =>
  apiPost<PublicPortfolioPlayback>(
    `/api/public/portfolio/${caseId}/playback-token`
  );

export const usePublicTeam = () =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-team'],
    queryFn: () => allPages<PublicTeamMember>('/api/public/team'),
  });

export const usePublicBrands = () =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-brands'],
    queryFn: () => allPages<PublicBrand>('/api/public/brands'),
  });

export const usePublicSocialAccounts = () =>
  useQuery({
    ...PUBLIC_CONTENT_QUERY_OPTIONS,
    queryKey: ['public-social-accounts'],
    queryFn: () => allPages<PublicSocialAccount>('/api/public/social-accounts'),
  });
