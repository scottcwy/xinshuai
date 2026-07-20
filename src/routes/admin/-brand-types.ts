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
