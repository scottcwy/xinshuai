import { createFileRoute } from '@tanstack/react-router';

import { SiteContentPage } from './-site-content-page';

function HomeContentPage() {
  return (
    <SiteContentPage
      contentKey="home-content"
      title="首页内容"
      description="维护固定首页区块草稿、预览、发布和版本历史；不提供任意页面搭建器。"
    />
  );
}

export const Route = createFileRoute('/admin/home-content')({
  component: HomeContentPage,
});
