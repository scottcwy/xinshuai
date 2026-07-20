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
