import { createFileRoute } from '@tanstack/react-router';

import { SiteContentPage } from './-site-content-page';

function HomeContentPage() {
  return (
    <SiteContentPage
      contentKey="home-content"
      title="首页内容"
      description="维护首页首屏、业务模块、合作问答和行动区，并管理草稿、发布与版本历史。"
    />
  );
}

export const Route = createFileRoute('/admin/home-content')({
  component: HomeContentPage,
});
