import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  CircleOff,
  FileWarning,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';

import { ApiError, apiGet } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export function AdminPageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-primary mb-2 text-xs font-semibold tracking-[0.18em] uppercase">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-6">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function AdminLoadingState({ label = '正在加载' }: { label?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => (
        <Card key={index}>
          <CardHeader className="gap-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-40" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-8 w-16" />
          </CardContent>
        </Card>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function AdminEmptyState({
  title = '暂无数据',
  description = '当前筛选范围没有可展示的数据。',
  action,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
        <CircleOff className="text-muted-foreground size-8" />
        <div>
          <p className="font-medium">{title}</p>
          <p className="text-muted-foreground mt-1 text-sm">{description}</p>
        </div>
        {action}
      </CardContent>
    </Card>
  );
}

export function AdminForbiddenState({
  title = '无权访问',
  description = '当前账号没有访问此页面的权限。',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <Card>
      <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
        <LockKeyhole className="text-destructive size-9" />
        <div>
          <p className="font-medium">{title}</p>
          <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
            {description}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

export function AdminConflictState({
  message = '数据版本已变化，请重新加载后再继续。',
  onReload,
}: {
  message?: string;
  onReload?: () => void;
}) {
  return (
    <Card>
      <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
        <AlertTriangle className="text-primary size-9" />
        <div>
          <p className="font-medium">发生版本冲突</p>
          <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
            {message}
          </p>
        </div>
        {onReload && (
          <Button variant="outline" onClick={onReload}>
            <RefreshCw />
            重新加载
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  if (error instanceof ApiError && error.isForbidden) {
    return <AdminForbiddenState />;
  }

  if (error instanceof ApiError && error.isUnauthorized) {
    return (
      <Card>
        <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
          <LockKeyhole className="text-destructive size-9" />
          <div>
            <p className="font-medium">登录状态已失效</p>
            <p className="text-muted-foreground mt-1 text-sm">
              请重新登录后继续操作。
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error instanceof ApiError && error.isConflict) {
    return <AdminConflictState message={error.message} onReload={onRetry} />;
  }

  return (
    <Card>
      <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
        <FileWarning className="text-destructive size-9" />
        <div>
          <p className="font-medium">加载失败</p>
          <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
            {error instanceof Error
              ? error.message
              : '请求未能完成，请稍后重试。'}
          </p>
        </div>
        {onRetry && (
          <Button variant="outline" onClick={onRetry}>
            <RefreshCw />
            重试
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminContractState({
  endpoint,
  fields,
  errorCodes,
}: {
  endpoint: string;
  fields: string;
  errorCodes: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <LoaderCircle className="text-primary size-4" />
          等待后端契约
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground leading-6">
          页面结构已准备，但后端尚未提供此接口。接口可用后将自动进入真实联调，不使用临时
          fixture。
        </p>
        <dl className="bg-muted/30 grid gap-2 rounded-lg border p-3 sm:grid-cols-[120px_1fr]">
          <dt className="text-muted-foreground">Endpoint</dt>
          <dd className="font-mono text-xs break-all">{endpoint}</dd>
          <dt className="text-muted-foreground">字段</dt>
          <dd>{fields}</dd>
          <dt className="text-muted-foreground">错误码</dt>
          <dd>{errorCodes}</dd>
        </dl>
        <div className="text-muted-foreground flex items-start gap-2 text-xs leading-5">
          <CheckCircle2 className="text-primary mt-0.5 size-4 shrink-0" />
          <span>当前页面只展示契约状态，不会把缺失接口伪装成空数据。</span>
        </div>
      </CardContent>
    </Card>
  );
}

export function AdminContractPage({
  title,
  description,
  endpoint,
  queryEndpoint,
  fields,
  errorCodes,
}: {
  title: string;
  description: string;
  endpoint: string;
  queryEndpoint?: string;
  fields: string;
  errorCodes: string;
}) {
  const query = useQuery({
    queryKey: ['admin-contract', queryEndpoint],
    queryFn: () => apiGet<unknown>(queryEndpoint as string),
    enabled: Boolean(queryEndpoint),
    retry: false,
  });

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="内部 Dashboard"
        title={title}
        description={description}
      />
      {!queryEndpoint && (
        <AdminContractState
          endpoint={endpoint}
          fields={fields}
          errorCodes={errorCodes}
        />
      )}
      {queryEndpoint && query.isPending && <AdminLoadingState />}
      {queryEndpoint &&
        query.isError &&
        query.error instanceof ApiError &&
        query.error.status === 404 && (
          <AdminContractState
            endpoint={endpoint}
            fields={fields}
            errorCodes={errorCodes}
          />
        )}
      {queryEndpoint &&
        query.isError &&
        !(query.error instanceof ApiError && query.error.status === 404) && (
          <AdminErrorState
            error={query.error}
            onRetry={() => query.refetch()}
          />
        )}
      {queryEndpoint && query.isSuccess && (
        <AdminEmptyState
          title="接口已连接"
          description="当前页面的真实字段和交互将在契约联调后接入。"
        />
      )}
    </div>
  );
}
