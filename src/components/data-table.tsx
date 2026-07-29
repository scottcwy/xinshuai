import { useEffect, useMemo, useRef, useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type VisibilityState,
} from '@tanstack/react-table';
import {
  ChevronLeft,
  ChevronRight,
  Columns3,
  RefreshCw,
  Search,
} from 'lucide-react';

import {
  parseHiddenColumnIds,
  serializeHiddenColumnIds,
} from '@/lib/table-preferences';
import { cn } from '@/lib/utils';
import { m } from '@/paraglide/messages.js';
import { AdminErrorState } from '@/components/admin/admin-state';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  id?: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
  enableHiding?: boolean;
}

export interface DataTableProps<T> {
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
  columnPreferenceKey?: string;
  tableLabel?: string;
  loading?: boolean;
  error?: unknown;
  labels?: {
    searchPlaceholder?: string;
    refresh?: string;
    retry?: string;
    reload?: string;
    columns?: string;
    columnVisibility?: string;
    total?: (count: number) => string;
    previous?: string;
    next?: string;
    noData?: string;
    forbidden?: string;
    conflict?: string;
    unauthorized?: string;
    error?: string;
    unauthorizedDescription?: string;
    requestFailed?: string;
    errorMessage?: (error: unknown) => string;
  };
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
  columnPreferenceKey,
  tableLabel = '数据表格',
  loading,
  error,
  labels,
}: DataTableProps<T>) {
  const [refreshing, setRefreshing] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [preferenceReady, setPreferenceReady] = useState(!columnPreferenceKey);
  const loadedPreferenceSignatureRef = useRef<string | undefined>(undefined);

  const columnIds = useMemo(
    () => columns.map((column, index) => column.id ?? `column-${index}`),
    [columns]
  );
  const columnIdsKey = columnIds.join('\u0000');
  const columnPreferenceStorageKey = columnPreferenceKey
    ? `admin-table-columns:${columnPreferenceKey}`
    : undefined;
  const preferenceSignature = columnPreferenceStorageKey
    ? `${columnPreferenceStorageKey}\u0000${columnIdsKey}`
    : undefined;

  useEffect(() => {
    if (!columnPreferenceStorageKey) {
      loadedPreferenceSignatureRef.current = undefined;
      setColumnVisibility({});
      setPreferenceReady(true);
      return;
    }

    setPreferenceReady(false);
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(columnPreferenceStorageKey);
    } catch {
      // Browser storage may be unavailable; the table remains usable.
    }

    const hiddenIds = parseHiddenColumnIds(raw, columnIds);
    setColumnVisibility(Object.fromEntries(hiddenIds.map((id) => [id, false])));
    loadedPreferenceSignatureRef.current = preferenceSignature;
    setPreferenceReady(true);
    // The string key avoids re-reading storage when callers recreate columns
    // with the same stable IDs on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnPreferenceStorageKey, columnIdsKey, preferenceSignature]);

  useEffect(() => {
    if (
      !columnPreferenceStorageKey ||
      !preferenceReady ||
      loadedPreferenceSignatureRef.current !== preferenceSignature
    ) {
      return;
    }

    const hiddenIds = Object.entries(columnVisibility)
      .filter(([id, visible]) => !visible && columnIds.includes(id))
      .map(([id]) => id);
    try {
      localStorage.setItem(
        columnPreferenceStorageKey,
        serializeHiddenColumnIds(hiddenIds)
      );
    } catch {
      // Browser storage may be unavailable; the table remains usable.
    }
  }, [
    columnPreferenceStorageKey,
    columnIdsKey,
    columnVisibility,
    preferenceReady,
    preferenceSignature,
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (page > totalPages) onPageChange(totalPages);
  }, [onPageChange, page, totalPages]);

  // Adapt the simple Column<T> shape to react-table column defs. Server-side
  // pagination stays fully controlled by the page/total props.
  const tableColumns = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((col, i) => ({
        id: columnIds[i],
        enableHiding: col.enableHiding !== false,
        header: () => col.header,
        cell: ({ row }) => col.cell(row.original),
        meta: { className: col.className, label: col.header },
      })),
    [columnIds, columns]
  );

  const table = useReactTable({
    data,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    rowCount: total,
    getRowId: (row) => rowKey(row),
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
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

  function toggleColumnVisibility(id: string, visible: boolean) {
    const column = table.getColumn(id);
    if (!column || !column.getCanHide()) return;
    if (!visible && table.getVisibleLeafColumns().length <= 1) return;
    column.toggleVisibility(visible);
  }

  const showColumnPreferences = Boolean(columnPreferenceStorageKey);
  const showHeader =
    onSearchChange || toolbar || onRefresh || showColumnPreferences;
  const busy = refreshing || loading;

  return (
    <div className="space-y-4">
      {showHeader && (
        <div className="flex flex-wrap items-center gap-2">
          {onSearchChange && (
            <div className="relative w-full min-w-0 sm:max-w-sm sm:flex-1">
              <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
              <Input
                value={search || ''}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={
                  searchPlaceholder ||
                  labels?.searchPlaceholder ||
                  m['common.search.placeholder']()
                }
                aria-label={
                  searchPlaceholder ||
                  labels?.searchPlaceholder ||
                  m['common.search.placeholder']()
                }
                className="h-9 pl-8"
              />
            </div>
          )}
          {toolbar && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {toolbar}
            </div>
          )}
          {(showColumnPreferences || onRefresh) && (
            <div className="ml-auto flex items-center gap-2">
              {showColumnPreferences && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon-lg"
                        className="size-11 sm:size-9"
                        aria-label={
                          labels?.columns ?? m['common.table.columns']()
                        }
                        title={labels?.columns ?? m['common.table.columns']()}
                      />
                    }
                  >
                    <Columns3 className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>
                      {labels?.columnVisibility ??
                        m['common.table.column_visibility']()}
                    </DropdownMenuLabel>
                    {table.getAllLeafColumns().map((column) => (
                      <DropdownMenuCheckboxItem
                        key={column.id}
                        checked={column.getIsVisible()}
                        disabled={!column.getCanHide()}
                        onCheckedChange={(checked) =>
                          toggleColumnVisibility(column.id, checked === true)
                        }
                      >
                        {(
                          column.columnDef.meta as
                            | { label?: string }
                            | undefined
                        )?.label ?? column.id}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {onRefresh && (
                <Button
                  variant="outline"
                  size="icon-lg"
                  className="size-11 sm:size-9"
                  onClick={handleRefresh}
                  disabled={busy}
                  aria-label={labels?.refresh ?? m['common.table.refresh']()}
                  title={labels?.refresh ?? m['common.table.refresh']()}
                >
                  <RefreshCw
                    className={cn(
                      'size-4',
                      busy && 'animate-spin motion-reduce:animate-none'
                    )}
                  />
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {loading && data.length > 0 && (
        <div
          className="text-muted-foreground flex items-center gap-2 text-xs"
          role="status"
          aria-live="polite"
        >
          <RefreshCw className="size-3 animate-spin motion-reduce:animate-none" />
          <span>正在刷新，保留当前结果</span>
        </div>
      )}

      <Table aria-label={tableLabel} aria-busy={busy}>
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
              <TableCell colSpan={table.getVisibleLeafColumns().length}>
                <AdminErrorState
                  error={error}
                  onRetry={onRefresh ? handleRefresh : undefined}
                  retrying={busy}
                  compact
                />
              </TableCell>
            </TableRow>
          ) : loading && data.length === 0 ? (
            Array.from({ length: 5 }, (_, rowIndex) => (
              <TableRow key={`skeleton-${rowIndex}`}>
                {table.getVisibleLeafColumns().map((column, columnIndex) => (
                  <TableCell
                    key={`${rowIndex}-${columnIndex}`}
                    className={
                      (column.columnDef.meta as { className?: string })
                        ?.className
                    }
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
                colSpan={table.getVisibleLeafColumns().length}
                className="text-muted-foreground py-8 text-center"
                role="status"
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
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {!error && (
        <div className="flex items-center justify-between px-2">
          <p className="text-muted-foreground text-sm">
            {labels?.total?.(total) ??
              m['common.table.total']({ count: total })}
          </p>
          {total > pageSize && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 sm:min-h-8"
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1 || busy}
              >
                <ChevronLeft className="size-4" />
                {labels?.previous || m['common.table.previous']()}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 sm:min-h-8"
                onClick={() => onPageChange(page + 1)}
                disabled={page >= totalPages || busy}
              >
                {labels?.next || m['common.table.next']()}
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
