import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft, ExternalLink } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { apiGet, apiPost } from '@/lib/api-client';
import {
  AdminErrorState,
  AdminLoadingState,
} from '@/components/admin/admin-state';
import {
  buildDefaultMediaContext,
  type AssignmentEditorMediaContext,
} from '@/components/editor/assignment-editor';
import { ReadonlyDoc } from '@/components/editor/readonly-doc';

type VersionDetail = {
  id: string;
  versionNo: number;
  name: string;
  changeNote: string | null;
  contentDoc: unknown;
  attachments: Array<{
    id: string;
    assetId: string;
    type: string;
    assetMimeType: string | null;
    assetOriginalName: string | null;
    assetSizeBytes: number | null;
  }>;
  createdAt: string;
  isCurrent: boolean;
};

function ReadonlyAssignmentVersionPage() {
  const { courseId, assignmentId, versionId } = Route.useParams();
  const query = useQuery({
    queryKey: ['admin-assignment-version', assignmentId, versionId],
    queryFn: () =>
      apiGet<VersionDetail>(
        `/api/admin/assignments/${encodeURIComponent(assignmentId)}/versions/${encodeURIComponent(versionId)}`
      ),
  });

  if (query.isPending) {
    return (
      <div className="mx-auto w-[min(100%-2rem,960px)] py-8">
        <AdminLoadingState label="正在加载作业版本" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="mx-auto w-[min(100%-2rem,960px)] py-8">
        <AdminErrorState
          error={query.error}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  }

  const version = query.data;
  const media: AssignmentEditorMediaContext | null = {
    scope: { scope: 'admin', courseId, assignmentId },
    assignmentId,
    getMediaUrl: async (assetId, disposition = 'inline') => {
      const result = await apiPost<{ url: string }>(
        `/api/admin/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/media/${encodeURIComponent(assetId)}/access`,
        { disposition }
      );
      return result.url;
    },
  };

  return (
    <div className="mx-auto w-[min(100%-2rem,960px)] py-8">
      <Link
        href={`/admin/courses/${courseId}/assignments`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft data-icon="inline-start" />
        返回作业列表
      </Link>
      <header className="mt-5 border-b pb-6">
        <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          原作业版本（只读）
        </p>
        <h1 className="mt-2 text-2xl font-semibold break-words">
          {version.name}
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          V{version.versionNo}
          {version.changeNote ? ` · ${version.changeNote}` : ''}
        </p>
      </header>
      <div className="mt-6">
        <ReadonlyDoc doc={version.contentDoc} media={media} />
      </div>
    </div>
  );
}

export const Route = createFileRoute(
  '/admin/courses/$courseId_/assignments/$assignmentId/versions/$versionId'
)({
  component: ReadonlyAssignmentVersionPage,
});
