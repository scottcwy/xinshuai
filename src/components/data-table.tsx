import { useMemo, useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileWarning,
  LockKeyhole,
  RefreshCw,
  Search,
} from 'lucide-react';

import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { m } from '@/paraglide/messages.js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface Column<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  search?: string;
  onSearchChange?: (search: string) => void;
  searchPlaceholder?: string;
  toolbar?: React.ReactNode;
  emptyText?: string;
  rowKey: (row: T) => string;
  onRefresh?: () => void | Promise<unknown>;
  loading?: boolean;
  error?: unknown;
}

export function DataTable<T>({
  columns,
  data,
  total,
  page,
  pageSize,
  onPageChange,
  search,
  onSearchChange,
  searchPlaceholder,
  toolbar,
  emptyText,
  rowKey,
  onRefresh,
  loading,
  error,
}: DataTableProps<T>) {
  const [refreshing, setRefreshing] = useState(false);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Adapt the simple Column<T> shape to react-table column defs. Server-side
  // pagination stays fully controlled by the page/total props.
  const tableColumns = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((col, i) => ({
        id: String(i),
        header: () => col.header,
        cell: ({ row }) => col.cell(row.original),
        meta: { className: col.className },
      })),
    [columns]
  );

  const table = useReactTable({
    data,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    rowCount: total,
    getRowId: (row) => rowKey(row),
  });

  async function handleRefresh() {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  const showHeader = onSearchChange || toolbar || onRefresh;
  const busy = refreshing || loading;

  const renderErrorState = () => {
    const forbidden = error instanceof ApiError && error.isForbidden;
    const conflict = error instanceof ApiError && error.isConflict;
    const unauthorized = error instanceof ApiError && error.isUnauthorized;
    const Icon = forbidden
      ? LockKeyhole
      : conflict
        ? AlertTriangle
        : FileWarning;
    const title = forbidden
      ? '无权访问'
      : conflict
        ? '发生版本冲突'
        : unauthorized
          ? '登录状态已失效'
          : '加载失败';
    const description =
      error instanceof Error
        ? error.message
        : unauthorized
          ? '请重新登录后继续操作。'
          : '请求未能完成，请稍后重试。';

    return (
      <div className="flex min-h-44 flex-col items-center justify-center gap-2 text-center">
        <Icon
          className={cn(
            'size-8',
            forbidden || unauthorized || !conflict
              ? 'text-destructive'
              : 'text-primary'
          )}
        />
        <p className="font-medium" role="alert">
          {title}
        </p>
        <p className="text-muted-foreground max-w-md text-sm">{description}</p>
        {onRefresh && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={busy}
          >
            <RefreshCw className={cn('size-4', busy && 'animate-spin')} />
            {conflict ? '重新加载' : '重试'}
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {showHeader && (
        <div className="flex items-center gap-2">
          {onSearchChange && (
            <div className="relative max-w-sm">
              <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
              <Input
                value={search || ''}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={
                  searchPlaceholder || m['common.search.placeholder']()
                }
                className="h-9 pl-8"
              />
            </div>
          )}
          {toolbar}
          {onRefresh && (
            <Button
              variant="outline"
              size="icon"
              className="ml-auto size-9"
              onClick={handleRefresh}
              disabled={busy}
              aria-label={m['common.table.refresh']()}
            >
              <RefreshCw className={cn('size-4', busy && 'animate-spin')} />
            </Button>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <Table aria-busy={busy}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={
                      (header.column.columnDef.meta as { className?: string })
                        ?.className
                    }
                  >
                    {flexRender(
                      header.column.columnDef.header,
                      header.getContext()
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody
            className={loading && data.length > 0 ? 'opacity-60' : undefined}
          >
            {error ? (
              <TableRow>
                <TableCell colSpan={columns.length}>
                  {renderErrorState()}
                </TableCell>
              </TableRow>
            ) : loading && data.length === 0 ? (
              Array.from({ length: 5 }, (_, rowIndex) => (
                <TableRow key={`skeleton-${rowIndex}`}>
                  {columns.map((column, columnIndex) => (
                    <TableCell
                      key={`${rowIndex}-${columnIndex}`}
                      className={column.className}
                    >
                      <Skeleton
                        className={columnIndex === 0 ? 'h-4 w-36' : 'h-4 w-24'}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="text-muted-foreground py-8 text-center"
                >
                  {emptyText || m['common.table.no_data']()}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={
                        (cell.column.columnDef.meta as { className?: string })
                          ?.className
                      }
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {!error && (
        <div className="flex items-center justify-between px-2">
          <p className="text-muted-foreground text-sm">
            {m['common.table.total']({ count: total })}
          </p>
          {total > pageSize && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1}
              >
                <ChevronLeft className="size-4" />
                {m['common.table.previous']()}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPageChange(page + 1)}
                disabled={page >= totalPages}
              >
                {m['common.table.next']()}
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
