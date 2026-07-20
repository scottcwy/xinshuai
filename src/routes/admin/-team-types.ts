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
