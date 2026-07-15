export type MediaKind = 'image' | 'video' | 'placeholder';

export type Media = {
  src?: string;
  alt: string;
  kind: MediaKind;
  width: number;
  height: number;
  sortOrder?: number;
};

export type Work = {
  title: string;
  kind: MediaKind;
  media?: Media;
  href?: string;
};

export type TeamMember = {
  id: string;
  name: string;
  role: string;
  location: string;
  experience: string;
  education?: string;
  honors?: string;
  bio: string;
  experienceText: string[];
  portrait: Media;
  works?: Work[];
};

export type PortfolioCategory = '全部' | 'AI 工作流' | '商业影像' | 'AIGC 培训';

export type PortfolioCase = {
  id: string;
  category: Exclude<PortfolioCategory, '全部'>;
  classification: string;
  title: string;
  client: string;
  completedAt: string;
  lead: string;
  cover: Media;
  overview?: string;
  sections?: { title: string; body?: string; items?: string[] }[];
};

export type AcademyCourse = {
  id: string;
  category: string;
  lessons: number;
  duration: string;
  title: string;
  href: string;
  cover: Media;
};
