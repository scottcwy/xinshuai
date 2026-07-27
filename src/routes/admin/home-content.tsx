import { createFileRoute } from '@tanstack/react-router';

import { SiteContentPage } from './-site-content-page';

function HomeContentPage() {
  return (
    <SiteContentPage
      contentKey="home-content"
      title="首页内容"
      description="维护首页内容草稿，预览修改效果，并管理发布与版本历史。"
    />
  );
}

export const Route = createFileRoute('/admin/home-content')({
  component: HomeContentPage,
});
