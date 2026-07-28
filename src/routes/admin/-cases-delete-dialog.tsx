import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

import { ApiError } from '@/lib/api-client';
import {
  AdminConflictState,
  AdminErrorState,
} from '@/components/admin/admin-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

import type { AdminPortfolioCase } from './-portfolio-types';

export function DeleteConfirmationDialog({
  item,
  confirmText,
  onConfirmTextChange,
  pending,
  writeConflict,
  writeError,
  onReloadAfterConflict,
  isListFetching,
  onRetryWrite,
  onConfirm,
  onCancel,
}: {
  item: AdminPortfolioCase | null;
  confirmText: string;
  onConfirmTextChange: (value: string) => void;
  pending: boolean;
  writeConflict: ApiError | null;
  writeError: Error | null;
  onReloadAfterConflict: () => void;
  isListFetching: boolean;
  onRetryWrite: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (item && inputRef.current) inputRef.current.focus();
  }, [item]);

  if (!item) return null;

  const expectedText = item.title;
  const canConfirm = confirmText === expectedText && !pending;

  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除案例</DialogTitle>
        </DialogHeader>
        {writeConflict && (
          <AdminConflictState
            message={writeConflict.message}
            onReload={onReloadAfterConflict}
            retrying={isListFetching}
            compact
          />
        )}
        {writeError && (
          <AdminErrorState
            error={writeError}
            onRetry={onRetryWrite}
            retrying={pending}
            title="操作失败"
            compact
          />
        )}
        <div className="bg-destructive/5 border-destructive/30 flex min-w-0 items-start gap-3 rounded-lg border p-3 text-sm">
          <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
          <dl className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[72px_1fr]">
            <dt className="text-muted-foreground">目标案例</dt>
            <dd className="min-w-0 font-medium break-words">{item.title}</dd>
            <dt className="text-muted-foreground">操作后果</dt>
            <dd className="min-w-0 break-words">
              该案例将从管理列表和官网隐藏；如果仍有关联团队成员，请先解除关联后再删除。
            </dd>
          </dl>
        </div>
        <div className="space-y-1.5 py-2">
          <label
            className="text-sm font-medium"
            htmlFor="delete-portfolio-confirm"
          >
            请输入案例标题 <strong>{expectedText}</strong> 确认删除：
          </label>
          <Input
            ref={inputRef}
            id="delete-portfolio-confirm"
            value={confirmText}
            onChange={(event) => onConfirmTextChange(event.target.value)}
            autoComplete="off"
            placeholder={expectedText}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            取消
          </Button>
          <Button
            variant="destructive"
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            确认删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
