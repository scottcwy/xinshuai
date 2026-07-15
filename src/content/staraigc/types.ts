export type Media = {
  src: string;
  alt: string;
  width?: number;
  height?: number;
};

export type PageShellContent = {
  eyebrow?: string;
  title: string;
  intro?: string;
};

export type TeamMember = {
  name: string;
  role: string;
  bio: string;
  avatar?: Media;
};

export type PortfolioCase = {
  slug: string;
  title: string;
  summary: string;
  cover: Media;
  tags?: string[];
  href?: string;
};

export type AcademyCourse = {
  slug: string;
  title: string;
  summary: string;
  duration?: string;
  cover?: Media;
  href?: string;
};

export type ContactServiceOption = {
  title: string;
  description: string;
  href?: string;
};

export type OfficeLocation = {
  city: string;
  address: string;
  note?: string;
};
