import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function SocialLinksPage() {
  return (
    <AdminContractRoutePage
      title="社交账号"
      description="维护官网展示的社交账号、Logo、HTTPS 链接、排序和显隐。"
      endpoint="/api/admin/{resource}"
      fields="name, logo_asset_id, link, sort_order, is_active, deleted_at"
      errorCodes="400 VALIDATION_ERROR / 401 UNAUTHORIZED / 403 FORBIDDEN"
    />
  );
}

export const Route = createFileRoute('/admin/social-links')({
  component: SocialLinksPage,
});
