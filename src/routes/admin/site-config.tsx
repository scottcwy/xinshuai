import { createFileRoute } from '@tanstack/react-router';

import { SiteContentPage } from './-site-content-page';

function SiteConfigPage() {
  return (
    <SiteContentPage
      contentKey="site-config"
      title="站点配置"
      description="维护站点信息草稿，预览修改效果，并管理发布与版本历史。"
    />
  );
}

export const Route = createFileRoute('/admin/site-config')({
  component: SiteConfigPage,
});
