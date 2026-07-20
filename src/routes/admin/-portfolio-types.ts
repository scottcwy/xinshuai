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
