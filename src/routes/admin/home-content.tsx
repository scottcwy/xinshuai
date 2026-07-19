import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function HomeContentPage() {
  return (
    <AdminContractRoutePage
      title="首页内容"
      description="编辑固定首页区块，草稿、预览和已发布版本保持分离。"
      endpoint="/api/admin/site-content/home-content"
      queryEndpoint="/api/admin/site-content/home-content"
      fields="draft_json, schema_version, version, published_version, versions"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409 VERSION_CONFLICT"
      workflow={['草稿', '预览', '发布', '版本', '回滚']}
      riskOperations={[
        {
          name: '回滚已发布版本',
          target: '目标版本、当前版本、影响范围',
          impact: '回滚会生成新的发布版本，不删除版本历史。',
        },
      ]}
    />
  );
}

export const Route = createFileRoute('/admin/home-content')({
  component: HomeContentPage,
});
