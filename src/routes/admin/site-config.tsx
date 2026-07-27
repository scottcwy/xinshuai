import { createFileRoute } from '@tanstack/react-router';

import { SiteContentPage } from './-site-content-page';

function SiteConfigPage() {
  return (
    <SiteContentPage
      contentKey="site-config"
      title="站点配置"
      description="维护站点基础信息、留言服务和页脚内容，并管理草稿、发布与版本历史。"
    />
  );
}

export const Route = createFileRoute('/admin/site-config')({
  component: SiteConfigPage,
});
