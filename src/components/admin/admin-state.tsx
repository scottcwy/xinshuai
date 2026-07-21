import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  CircleOff,
  FileWarning,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';

import { usePathname, useRouter } from '@/core/i18n/navigation';
import { ApiError, apiGet } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { adminErrorMessage } from '@/components/admin/admin-labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

function AdminStateSurface({
  compact = false,
  className,
  children,
}: {
  compact?: boolean;
  className: string;
  children: React.ReactNode;
}) {
  if (compact) {
    return <div className={cn(className, 'min-h-24')}>{children}</div>;
  }

  return (
    <Card>
      <CardContent className={className}>{children}</CardContent>
    </Card>
  );
}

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
          <p className="text-muted-foreground mb-1 text-xs font-medium">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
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
    <div
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      role="status"
      aria-busy="true"
    >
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

export function AdminShellLoadingState({
  label = '正在加载管理后台',
}: {
  label?: string;
}) {
  return (
    <div
      className="bg-background flex min-h-screen items-center justify-center p-6"
      role="status"
      aria-busy="true"
    >
      <div className="w-full max-w-sm space-y-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-full" />
        <span className="sr-only">{label}</span>
      </div>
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
          <p className="font-medium" role="status">
            {title}
          </p>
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
  compact = false,
}: {
  title?: string;
  description?: string;
  compact?: boolean;
}) {
  return (
    <AdminStateSurface
      compact={compact}
      className="flex min-h-64 flex-col items-center justify-center gap-3 text-center"
    >
      <LockKeyhole className="text-destructive size-9" />
      <div>
        <p className="font-medium" role="alert">
          {title}
        </p>
        <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
          {description}
        </p>
      </div>
    </AdminStateSurface>
  );
}

export function AdminReadOnlyNotice({
  resource = '此页面',
}: {
  resource?: string;
}) {
  return (
    <div
      className="bg-muted/20 flex min-w-0 items-start gap-3 rounded-lg border border-dashed p-4"
      role="status"
    >
      <LockKeyhole className="text-muted-foreground mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="text-sm font-medium">只有读取权限</p>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          当前账号可以查看{resource}
          ，但没有写入权限；创建、编辑、删除和状态操作入口已隐藏。
        </p>
      </div>
    </div>
  );
}

export function AdminNotFoundState({
  title = '资源不存在',
  description = '请求的资源不存在或已被删除。',
  onRetry,
  retrying = false,
  compact = false,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retrying?: boolean;
  compact?: boolean;
}) {
  return (
    <AdminStateSurface
      compact={compact}
      className="flex min-h-64 flex-col items-center justify-center gap-3 text-center"
    >
      <CircleOff className="text-muted-foreground size-9" />
      <div>
        <p className="font-medium" role="alert">
          {title}
        </p>
        <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
          {description}
        </p>
      </div>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} disabled={retrying}>
          <RefreshCw
            className={
              retrying ? 'animate-spin motion-reduce:animate-none' : undefined
            }
          />
          重新加载
        </Button>
      )}
    </AdminStateSurface>
  );
}

export function AdminConflictState({
  message = '数据版本已变化，请重新加载后再继续。',
  onReload,
  retrying = false,
  compact = false,
}: {
  message?: string;
  onReload?: () => void;
  retrying?: boolean;
  compact?: boolean;
}) {
  return (
    <AdminStateSurface
      compact={compact}
      className="flex min-h-64 flex-col items-center justify-center gap-3 text-center"
    >
      <AlertTriangle className="text-primary size-9" />
      <div>
        <p className="font-medium" role="alert">
          发生冲突
        </p>
        <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
          {message}
        </p>
      </div>
      {onReload && (
        <Button variant="outline" onClick={onReload} disabled={retrying}>
          <RefreshCw
            className={
              retrying ? 'animate-spin motion-reduce:animate-none' : undefined
            }
          />
          重新加载
        </Button>
      )}
    </AdminStateSurface>
  );
}

function getAdminErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.code === 'NETWORK_ERROR') {
    return adminErrorMessage(error, '网络请求失败，请检查网络连接后重试。');
  }

  return adminErrorMessage(error);
}

export function AdminErrorState({
  error,
  onRetry,
  retrying = false,
  title = '加载失败',
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  title?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const redirectingRef = useRef(false);

  useEffect(() => {
    if (!(error instanceof ApiError) || !error.isUnauthorized) {
      redirectingRef.current = false;
      return;
    }
    if (redirectingRef.current) return;

    redirectingRef.current = true;
    const search = typeof window !== 'undefined' ? window.location.search : '';
    router.push(
      `/sign-in?callbackUrl=${encodeURIComponent(`${pathname}${search}`)}`
    );
  }, [error, pathname, router]);

  if (error instanceof ApiError && error.isForbidden) {
    return <AdminForbiddenState compact={compact} />;
  }

  if (error instanceof ApiError && error.isUnauthorized) {
    return (
      <AdminStateSurface
        compact={compact}
        className="flex min-h-64 flex-col items-center justify-center gap-3 text-center"
      >
        <LockKeyhole className="text-destructive size-9" />
        <div>
          <p className="font-medium" role="alert">
            登录状态已失效
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            请重新登录后继续操作。
          </p>
        </div>
      </AdminStateSurface>
    );
  }

  if (error instanceof ApiError && error.status === 404) {
    return (
      <AdminNotFoundState
        description={error.message}
        onRetry={onRetry}
        retrying={retrying}
        compact={compact}
      />
    );
  }

  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        message={error.message}
        onReload={onRetry}
        retrying={retrying}
        compact={compact}
      />
    );
  }

  return (
    <AdminStateSurface
      compact={compact}
      className="flex min-h-64 flex-col items-center justify-center gap-3 text-center"
    >
      <FileWarning className="text-destructive size-9" />
      <div>
        <p className="font-medium" role="alert">
          {title}
        </p>
        <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
          {getAdminErrorMessage(error)}
        </p>
      </div>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} disabled={retrying}>
          <RefreshCw
            className={
              retrying ? 'animate-spin motion-reduce:animate-none' : undefined
            }
          />
          重试
        </Button>
      )}
    </AdminStateSurface>
  );
}

export function AdminContractState({
  endpoint,
  fields,
  errorCodes,
  connected = false,
  onRetry,
  retrying = false,
}: {
  endpoint: string;
  fields: string;
  errorCodes: string;
  connected?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle className="flex items-center gap-2 text-base">
          {connected ? (
            <CheckCircle2 className="text-primary size-4" />
          ) : (
            <CircleOff className="text-muted-foreground size-4" />
          )}
          {connected ? '接口已连接' : '等待后端契约'}
        </CardTitle>
        {onRetry && (
          <Button
            variant="outline"
            size="icon"
            onClick={onRetry}
            disabled={retrying}
            aria-label="重新检查接口"
            title="重新检查接口"
          >
            <RefreshCw
              className={
                retrying ? 'animate-spin motion-reduce:animate-none' : undefined
              }
            />
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground leading-6">
          {connected
            ? '接口已经响应，但固定字段 Schema 和写入交互仍待冻结；字段契约待接入后才能启用表单。'
            : '页面结构已准备，但后端尚未提供此接口。接口可用后将自动进入真实联调，不使用临时数据。'}
        </p>
        <dl className="bg-muted/30 grid min-w-0 gap-2 rounded-lg border p-3 sm:grid-cols-[120px_1fr]">
          <dt className="text-muted-foreground">接口地址</dt>
          <dd className="font-mono text-xs break-all">{endpoint}</dd>
          <dt className="text-muted-foreground">字段</dt>
          <dd className="min-w-0 break-words">{fields}</dd>
          <dt className="text-muted-foreground">错误码</dt>
          <dd className="min-w-0 break-words">{errorCodes}</dd>
        </dl>
        <div className="text-muted-foreground flex items-start gap-2 text-xs leading-5">
          <CheckCircle2 className="text-primary mt-0.5 size-4 shrink-0" />
          <span>
            {connected
              ? '当前页面只展示契约状态，不会把未冻结字段伪装成可编辑表单。'
              : '当前页面只展示契约状态，不会把缺失接口伪装成空数据。'}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

export function AdminUnavailableRouteState({ pathname }: { pathname: string }) {
  return (
    <Card>
      <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
        <CircleOff className="text-muted-foreground size-9" />
        <div>
          <p className="font-medium" role="alert">
            页面未纳入当前管理后台
          </p>
          <p className="text-muted-foreground mt-1 max-w-md text-sm leading-6">
            该地址不是当前内部后台的信息架构页面，旧版业务页面不会通过直接 URL
            继续渲染。
          </p>
          <code className="bg-muted mt-3 inline-block max-w-full rounded px-2 py-1 text-xs break-all">
            {pathname}
          </code>
        </div>
      </CardContent>
    </Card>
  );
}

export function AdminContractWorkflowState({
  title = '内容工作流',
  operations,
}: {
  title?: string;
  operations: readonly string[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ol
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          aria-label={title}
        >
          {operations.map((operation) => (
            <li
              key={operation}
              aria-disabled="true"
              className="flex min-w-0 items-center justify-between gap-3 rounded-md border p-3"
            >
              <span className="min-w-0 truncate text-sm">{operation}</span>
              <Badge
                className="max-w-full shrink-0 text-right leading-5 whitespace-normal"
                variant="outline"
                role="status"
              >
                字段契约待接入
              </Badge>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

export interface AdminContractRiskOperation {
  name: string;
  target: string;
  impact: string;
}

export function AdminContractRiskState({
  operations,
}: {
  operations: readonly AdminContractRiskOperation[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <AlertTriangle className="text-primary size-4" />
          高风险操作边界
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2">
        {operations.map((operation, index) => {
          const passwordId = `contract-risk-password-${index}`;
          return (
            <div
              key={operation.name}
              role="group"
              aria-label={operation.name}
              aria-disabled="true"
              className="min-w-0 rounded-md border p-4"
            >
              <div className="flex min-w-0 items-start gap-3">
                <AlertTriangle className="text-primary mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-3">
                  <p className="font-medium break-words">{operation.name}</p>
                  <dl className="grid min-w-0 gap-2 text-sm sm:grid-cols-[72px_1fr]">
                    <dt className="text-muted-foreground">目标对象</dt>
                    <dd className="min-w-0 break-words">{operation.target}</dd>
                    <dt className="text-muted-foreground">操作后果</dt>
                    <dd className="min-w-0 break-words">{operation.impact}</dd>
                  </dl>
                  <div className="space-y-2 border-t pt-3">
                    <label htmlFor={passwordId} className="text-sm font-medium">
                      当前密码
                    </label>
                    <Input
                      id={passwordId}
                      type="password"
                      disabled
                      placeholder="字段契约待接入"
                      aria-label={`${operation.name}的当前密码`}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline">字段契约待接入</Badge>
                      <Button type="button" size="sm" disabled>
                        <LockKeyhole className="size-4" />
                        等待接口契约
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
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
  workflow,
  riskOperations,
}: {
  title: string;
  description: string;
  endpoint: string;
  queryEndpoint?: string;
  fields: string;
  errorCodes: string;
  workflow?: readonly string[];
  riskOperations?: readonly AdminContractRiskOperation[];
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
        eyebrow="管理后台"
        title={title}
        description={description}
        action={
          queryEndpoint && (
            <Button
              variant="outline"
              size="icon-lg"
              onClick={() => query.refetch()}
              disabled={query.isFetching}
              aria-label="重新检查接口"
              title="重新检查接口"
            >
              <RefreshCw
                className={
                  query.isFetching
                    ? 'animate-spin motion-reduce:animate-none'
                    : undefined
                }
              />
            </Button>
          )
        }
      />
      {workflow && workflow.length > 0 && (
        <AdminContractWorkflowState operations={workflow} />
      )}
      {riskOperations && riskOperations.length > 0 && (
        <AdminContractRiskState operations={riskOperations} />
      )}
      {!queryEndpoint && (
        <AdminContractState
          endpoint={endpoint}
          fields={fields}
          errorCodes={errorCodes}
        />
      )}
      {queryEndpoint && query.isPending && <AdminLoadingState />}
      {queryEndpoint && query.isError && (
        <AdminErrorState
          error={query.error}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
        />
      )}
      {queryEndpoint && query.isSuccess && (
        <AdminContractState
          endpoint={endpoint}
          fields={fields}
          errorCodes={errorCodes}
          connected
        />
      )}
    </div>
  );
}
