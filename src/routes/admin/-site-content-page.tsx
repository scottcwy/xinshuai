import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  History,
  LockKeyhole,
  RefreshCw,
  Send,
  Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminConflictState,
  AdminErrorState,
  AdminForbiddenState,
  AdminLoadingState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { TextField } from '@/components/form-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

import {
  HomeContentDraftEditor,
  SiteContentDraftEditor,
} from './-site-content-editor';
import {
  normalizeHomeContentDraft,
  normalizeSiteConfigDraft,
  normalizeSiteContentDocument,
  normalizeSiteContentVersions,
  type SiteContentKey,
  type SiteContentVersion,
} from './-site-content-types';

const rollbackSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
});

type RollbackFormValues = z.infer<typeof rollbackSchema>;

const EMPTY_ROLLBACK_FORM: RollbackFormValues = {
  currentPassword: '',
};

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

function DraftPreviewSummary({
  contentKey,
  draft,
}: {
  contentKey: SiteContentKey;
  draft: unknown;
}) {
  if (contentKey === 'site-config') {
    const content = normalizeSiteConfigDraft(draft);
    return (
      <dl className="grid gap-3 text-sm sm:grid-cols-[112px_1fr]">
        <dt className="text-muted-foreground">品牌名称</dt>
        <dd className="break-words">{content.brandName}</dd>
        <dt className="text-muted-foreground">联系邮箱</dt>
        <dd className="break-all">{content.contactEmail}</dd>
        <dt className="text-muted-foreground">留言服务</dt>
        <dd className="break-words">
          {content.inquiryServices.map((service) => service.label).join('、')}
        </dd>
        <dt className="text-muted-foreground">页脚文案</dt>
        <dd className="break-words">{content.footerText}</dd>
      </dl>
    );
  }

  const content = normalizeHomeContentDraft(draft);
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-[112px_1fr]">
      <dt className="text-muted-foreground">首屏标题</dt>
      <dd className="break-words">
        {content.hero.title} {content.hero.accent}
      </dd>
      <dt className="text-muted-foreground">业务模块</dt>
      <dd>{content.businesses.length} 项</dd>
      <dt className="text-muted-foreground">合作问答</dt>
      <dd>{content.faq.items.length} 项</dd>
      <dt className="text-muted-foreground">主按钮</dt>
      <dd className="break-words">{content.hero.primaryAction.label}</dd>
    </dl>
  );
}

function endpoint(key: SiteContentKey, suffix = '') {
  return '/api/admin/site-content/' + encodeURIComponent(key) + suffix;
}

function MutationFeedback({
  error,
  title,
  onRetry,
  onReload,
  retrying,
}: {
  error: unknown;
  title: string;
  onRetry: () => void;
  onReload: () => void;
  retrying: boolean;
}) {
  if (!error) return null;
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        compact
        message={error.message}
        onReload={onReload}
        retrying={retrying}
      />
    );
  }
  return (
    <AdminErrorState
      compact
      error={error}
      onRetry={onRetry}
      retrying={retrying}
      title={title}
    />
  );
}

export function SiteContentPage({
  contentKey,
  title,
  description,
}: {
  contentKey: SiteContentKey;
  title: string;
  description: string;
}) {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canRead =
    permissionsQuery.data?.hasPermission('site-content.read') ?? false;
  const canWrite =
    permissionsQuery.data?.hasPermission('site-content.write') ?? false;
  const canPublish =
    permissionsQuery.data?.hasPermission('site-content.publish') ?? false;
  const [rollbackVersion, setRollbackVersion] =
    useState<SiteContentVersion | null>(null);
  const [rollbackOpen, setRollbackOpen] = useState(false);

  const documentQuery = useQuery({
    queryKey: ['admin-site-content', contentKey],
    queryFn: async () =>
      normalizeSiteContentDocument(await apiGet<unknown>(endpoint(contentKey))),
    enabled: canRead,
    retry: false,
  });

  const previewQuery = useQuery({
    queryKey: ['admin-site-content-preview', contentKey],
    queryFn: async () =>
      normalizeSiteContentDocument(
        await apiGet<unknown>(endpoint(contentKey, '/preview'))
      ),
    enabled: canRead && documentQuery.isSuccess,
    retry: false,
  });

  const versionsQuery = useQuery({
    queryKey: ['admin-site-content-versions', contentKey],
    queryFn: async () =>
      normalizeSiteContentVersions(
        await apiGet<unknown>(endpoint(contentKey, '/versions'))
      ),
    enabled: canRead && documentQuery.isSuccess,
    retry: false,
  });

  const publishMutation = useMutation({
    mutationFn: (input: { version: number }) =>
      apiPost<unknown>(endpoint(contentKey, '/publish'), input),
    onSuccess: () => {
      toast.success('内容已发布');
      queryClient.invalidateQueries({
        queryKey: ['admin-site-content', contentKey],
      });
      queryClient.invalidateQueries({
        queryKey: ['admin-site-content-preview', contentKey],
      });
      queryClient.invalidateQueries({
        queryKey: ['admin-site-content-versions', contentKey],
      });
    },
  });

  const rollbackForm = useForm({
    defaultValues: EMPTY_ROLLBACK_FORM,
    validators: { onSubmit: rollbackSchema },
    onSubmit: async ({ value }) => {
      if (!rollbackVersion || !documentQuery.data) return;
      await rollbackMutation.mutateAsync({
        version: documentQuery.data.version,
        sourceVersion: rollbackVersion.version,
        currentPassword: value.currentPassword,
      });
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: (input: {
      version: number;
      sourceVersion: number;
      currentPassword: string;
    }) =>
      apiPost<unknown>(endpoint(contentKey, '/rollback'), {
        version: input.version,
        sourceVersion: input.sourceVersion,
        currentPassword: input.currentPassword,
      }),
    onSuccess: () => {
      toast.success('内容已回滚并生成新版本');
      rollbackForm.reset();
      setRollbackVersion(null);
      setRollbackOpen(false);
      invalidateContentQueries();
    },
  });

  function invalidateContentQueries() {
    queryClient.invalidateQueries({
      queryKey: ['admin-site-content', contentKey],
    });
    queryClient.invalidateQueries({
      queryKey: ['admin-site-content-preview', contentKey],
    });
    queryClient.invalidateQueries({
      queryKey: ['admin-site-content-versions', contentKey],
    });
  }

  function reloadContent() {
    void documentQuery.refetch();
    if (documentQuery.isSuccess) {
      void previewQuery.refetch();
      void versionsQuery.refetch();
    }
  }

  function openRollback(version: SiteContentVersion) {
    rollbackMutation.reset();
    rollbackForm.reset({ currentPassword: '' });
    setRollbackVersion(version);
    setRollbackOpen(true);
  }

  function closeRollback() {
    if (rollbackMutation.isPending) return;
    rollbackMutation.reset();
    rollbackForm.reset();
    setRollbackVersion(null);
    setRollbackOpen(false);
  }

  function retryPublish() {
    if (publishMutation.variables) {
      publishMutation.mutate(publishMutation.variables);
    }
  }

  function retryRollback() {
    if (rollbackMutation.variables) {
      rollbackMutation.mutate(rollbackMutation.variables);
    }
  }

  const document = documentQuery.data;
  const versions = versionsQuery.data ?? [];
  const publishEnabled = Boolean(
    document &&
    canPublish &&
    document.version > 0 &&
    document.version !== document.publishedVersion
  );

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="管理后台 / 官网内容"
        title={title}
        description={description}
        action={
          <Button
            variant="outline"
            size="icon-lg"
            onClick={reloadContent}
            disabled={
              permissionsQuery.isFetching ||
              documentQuery.isFetching ||
              previewQuery.isFetching ||
              versionsQuery.isFetching
            }
            aria-label="重新加载内容"
            title="重新加载内容"
          >
            <RefreshCw
              className={
                documentQuery.isFetching
                  ? 'animate-spin motion-reduce:animate-none'
                  : undefined
              }
            />
          </Button>
        }
      />

      {permissionsQuery.isPending && <AdminLoadingState label="正在加载权限" />}
      {permissionsQuery.isError && (
        <AdminErrorState
          error={permissionsQuery.error}
          onRetry={() => permissionsQuery.refetch()}
          retrying={permissionsQuery.isFetching}
          title="加载内容权限失败"
        />
      )}
      {!permissionsQuery.isPending &&
        !permissionsQuery.isError &&
        canRead &&
        !canWrite && <AdminReadOnlyNotice resource={title} />}
      {!permissionsQuery.isPending && !permissionsQuery.isError && !canRead && (
        <AdminForbiddenState
          title="无站点内容读取权限"
          description="当前账号没有读取站点内容的权限。"
        />
      )}

      {canRead && documentQuery.isPending && (
        <AdminLoadingState label="正在加载站点内容" />
      )}
      {canRead && documentQuery.isError && (
        <AdminErrorState
          error={documentQuery.error}
          onRetry={() => documentQuery.refetch()}
          retrying={documentQuery.isFetching}
          title="加载站点内容失败"
        />
      )}

      {canRead && document && (
        <>
          {publishMutation.error && (
            <MutationFeedback
              error={publishMutation.error}
              title="发布失败"
              onRetry={retryPublish}
              onReload={() => {
                publishMutation.reset();
                reloadContent();
              }}
              retrying={publishMutation.isPending}
            />
          )}
          {rollbackMutation.error && !rollbackOpen && (
            <MutationFeedback
              error={rollbackMutation.error}
              title="回滚失败"
              onRetry={retryRollback}
              onReload={() => {
                rollbackMutation.reset();
                reloadContent();
              }}
              retrying={rollbackMutation.isPending}
            />
          )}

          <div className="grid min-w-0 gap-6 xl:grid-cols-2">
            <section className="min-w-0 rounded-md border p-4 lg:p-5">
              <div className="mb-5 flex min-w-0 flex-col gap-2 border-b pb-4">
                <h2 className="flex items-center gap-2 text-base font-medium">
                  <History className="size-4" />
                  草稿
                </h2>
                <p className="text-muted-foreground text-sm">
                  草稿版本 {document.version}，最后更新于{' '}
                  {formatDate(document.updatedAt)}
                </p>
              </div>
              {contentKey === 'site-config' ? (
                <SiteContentDraftEditor
                  contentKey={contentKey}
                  document={document}
                  canWrite={canWrite}
                  onSaved={invalidateContentQueries}
                  onReload={reloadContent}
                />
              ) : (
                <HomeContentDraftEditor
                  contentKey={contentKey}
                  document={document}
                  canWrite={canWrite}
                  onSaved={invalidateContentQueries}
                  onReload={reloadContent}
                />
              )}
            </section>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Eye className="size-4" />
                  草稿预览
                </CardTitle>
                <CardDescription>
                  预览读取当前草稿，不会改变公开官网内容。
                </CardDescription>
              </CardHeader>
              <CardContent>
                {previewQuery.isPending && (
                  <div className="space-y-3" role="status" aria-busy="true">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-32 w-full" />
                  </div>
                )}
                {previewQuery.isError && (
                  <AdminErrorState
                    compact
                    error={previewQuery.error}
                    onRetry={() => previewQuery.refetch()}
                    retrying={previewQuery.isFetching}
                    title="加载预览失败"
                  />
                )}
                {previewQuery.data && (
                  <div className="bg-muted/30 rounded-md border p-4">
                    <DraftPreviewSummary
                      contentKey={contentKey}
                      draft={previewQuery.data.draft}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Send className="size-4" />
                  发布
                </CardTitle>
                <CardDescription>
                  发布会把当前草稿写入新版本；版本冲突时必须重新加载。
                </CardDescription>
              </div>
              <Button
                onClick={() =>
                  publishMutation.mutate({ version: document.version })
                }
                disabled={!publishEnabled || publishMutation.isPending}
              >
                <Send data-icon="inline-start" />
                {publishMutation.isPending ? '发布中' : '发布当前草稿'}
              </Button>
            </CardHeader>
            <CardContent>
              <dl className="grid min-w-0 gap-2 text-sm sm:grid-cols-[120px_1fr]">
                <dt className="text-muted-foreground">当前版本</dt>
                <dd>{document.version}</dd>
                <dt className="text-muted-foreground">已发布版本</dt>
                <dd>{document.publishedVersion ?? '尚未发布'}</dd>
                <dt className="text-muted-foreground">已发布时间</dt>
                <dd>{formatDate(document.publishedAt)}</dd>
              </dl>
              {!canPublish && (
                <p className="text-muted-foreground mt-3 text-sm">
                  当前账号没有发布权限，发布入口已禁用。
                </p>
              )}
              {canPublish && document.version === document.publishedVersion && (
                <p className="text-muted-foreground mt-3 text-sm">
                  当前草稿版本已经发布。
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4" />
                发布版本
              </CardTitle>
              <CardDescription>
                版本只读展示；回滚会生成新版本，不删除历史记录。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {versionsQuery.isPending && (
                <div className="space-y-2" role="status" aria-busy="true">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              )}
              {versionsQuery.isError && (
                <AdminErrorState
                  compact
                  error={versionsQuery.error}
                  onRetry={() => versionsQuery.refetch()}
                  retrying={versionsQuery.isFetching}
                  title="加载版本历史失败"
                />
              )}
              {versionsQuery.isSuccess && versions.length === 0 && (
                <div
                  className="flex min-h-32 flex-col items-center justify-center gap-2 text-center"
                  role="status"
                >
                  <p className="font-medium">暂无已发布版本</p>
                  <p className="text-muted-foreground text-sm">
                    保存并发布草稿后，版本历史会显示在这里。
                  </p>
                </div>
              )}
              {versionsQuery.isSuccess && versions.length > 0 && (
                <div className="flex min-w-0 flex-col gap-2">
                  {versions.map((version) => (
                    <div
                      key={version.id}
                      className="flex min-w-0 flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">
                            版本 {version.version}
                          </Badge>
                          {document.publishedVersion === version.version && (
                            <Badge>当前发布</Badge>
                          )}
                        </div>
                        <p className="text-muted-foreground mt-1 text-xs">
                          发布时间：{formatDate(version.publishedAt)}
                        </p>
                        <p className="text-muted-foreground font-mono text-xs break-all">
                          {version.id}
                        </p>
                      </div>
                      {canPublish && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openRollback(version)}
                          disabled={rollbackMutation.isPending}
                          title={'回滚到版本 ' + version.version}
                        >
                          <Undo2 data-icon="inline-start" />
                          回滚到此版本
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Dialog
        open={rollbackOpen}
        onOpenChange={(open) =>
          open ? setRollbackOpen(true) : closeRollback()
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LockKeyhole className="size-4" />
              回滚站点内容
            </DialogTitle>
            <DialogDescription>
              这是高风险操作，需要当次输入当前密码。
            </DialogDescription>
          </DialogHeader>
          {rollbackVersion && document && (
            <div className="bg-destructive/5 border-destructive/30 min-w-0 rounded-md border p-3 text-sm">
              <dl className="grid min-w-0 gap-2 sm:grid-cols-[88px_1fr]">
                <dt className="text-muted-foreground">目标版本</dt>
                <dd className="min-w-0 font-medium break-words">
                  {rollbackVersion.version}
                </dd>
                <dt className="text-muted-foreground">当前版本</dt>
                <dd>{document.version}</dd>
                <dt className="text-muted-foreground">操作后果</dt>
                <dd className="min-w-0 break-words">
                  回滚会把目标内容发布为新版本，不删除既有版本历史。
                </dd>
              </dl>
            </div>
          )}
          {rollbackMutation.error && (
            <MutationFeedback
              error={rollbackMutation.error}
              title="回滚失败"
              onRetry={retryRollback}
              onReload={() => {
                rollbackMutation.reset();
                reloadContent();
              }}
              retrying={rollbackMutation.isPending}
            />
          )}
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void rollbackForm.handleSubmit();
            }}
          >
            <rollbackForm.Field name="currentPassword">
              {(field) => (
                <TextField
                  field={field}
                  label="当前密码"
                  type="password"
                  autoComplete="current-password"
                  required
                  disabled={rollbackMutation.isPending}
                />
              )}
            </rollbackForm.Field>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeRollback}
                disabled={rollbackMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={rollbackMutation.isPending || !rollbackVersion}
              >
                {rollbackMutation.isPending ? '回滚中' : '确认回滚'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
