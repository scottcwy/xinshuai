import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { apiGet } from '@/lib/api-client';
import {
  AdminContractState,
  AdminContractWorkflowState,
  AdminErrorState,
  AdminLoadingState,
  AdminPageHeader,
} from '@/components/admin/admin-state';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import type { AdminCourse } from '../-course-types';

function CourseDetailPage() {
  const { courseId } = Route.useParams();
  const query = useQuery({
    queryKey: ['admin-course', courseId],
    queryFn: () =>
      apiGet<AdminCourse>(`/api/admin/courses/${encodeURIComponent(courseId)}`),
    enabled: Boolean(courseId),
    retry: false,
  });

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <Link
        href="/admin/courses"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft className="size-4" />
        返回课程列表
      </Link>

      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title={query.data?.title ?? '课程详情'}
        description={
          query.data?.excerpt ??
          '查看课程固定字段；结构编排和发布操作等待详情契约接入。'
        }
      />

      {query.isPending && <AdminLoadingState />}
      {query.isError && (
        <AdminErrorState
          error={query.error}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      )}
      {query.isSuccess && query.data && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">课程属性</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-3 text-sm sm:grid-cols-[120px_1fr]">
                  <dt className="text-muted-foreground">分类</dt>
                  <dd>{query.data.category || '—'}</dd>
                  <dt className="text-muted-foreground">封面资产</dt>
                  <dd className="font-mono text-xs break-all">
                    {query.data.cover_asset_id || '—'}
                  </dd>
                  <dt className="text-muted-foreground">访问策略</dt>
                  <dd>
                    <Badge variant="outline">
                      {query.data.access_policy === 'free' ? '免费' : '受限'}
                    </Badge>
                  </dd>
                  <dt className="text-muted-foreground">资格天数</dt>
                  <dd>
                    {query.data.access_policy === 'restricted' &&
                    query.data.access_days != null
                      ? `${query.data.access_days} 天`
                      : '不限制'}
                  </dd>
                  <dt className="text-muted-foreground">发布状态</dt>
                  <dd>{query.data.is_published ? '已发布' : '草稿'}</dd>
                  <dt className="text-muted-foreground">排序</dt>
                  <dd>{query.data.sort_order}</dd>
                  <dt className="text-muted-foreground">正文</dt>
                  <dd>{query.data.content_html ? '已配置' : '暂无正文'}</dd>
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">课程摘要</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground text-sm leading-6 whitespace-pre-wrap">
                  {query.data.excerpt || '暂无摘要字段内容。'}
                </p>
              </CardContent>
            </Card>
          </div>

          <AdminContractWorkflowState
            title="课程运营状态"
            operations={['章节与小节', '视频与作业', '教师绑定', '发布前校验']}
          />

          <AdminContractState
            endpoint={`/api/admin/courses/${encodeURIComponent(courseId)}/chapters; /api/admin/chapters/:chapterId/lessons; /api/admin/assignments; GET/PUT /api/admin/courses/:courseId/teachers`}
            fields="章节、小节、视频、作业引用、教师绑定和发布校验结果"
            errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 404（稳定错误码待契约冻结） / 409（稳定错误码待契约冻结）"
          />
        </>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/courses/$courseId')({
  component: CourseDetailPage,
});
