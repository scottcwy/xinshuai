import { createFileRoute } from '@tanstack/react-router';

import { SiteContentPage } from './-site-content-page';

function SiteConfigPage() {
  return (
    <SiteContentPage
      contentKey="site-config"
      title="站点配置"
      description="维护站点配置固定字段草稿、预览、发布和版本历史；发布和回滚遵循版本冲突与当前密码校验。"
    />
  );
}

export const Route = createFileRoute('/admin/site-config')({
  component: SiteConfigPage,
});
