export interface AdminCourse {
  id: string;
  title: string;
  category: string | null;
  excerpt: string | null;
  content_html: string | null;
  cover_asset_id: string | null;
  access_policy: 'free' | 'restricted';
  access_days: number | null;
  is_published: boolean;
  sort_order: number;
}
