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

import type { AdminTeamMember } from './-team-types';

export function DeleteConfirmationDialog({
  member,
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
  member: AdminTeamMember | null;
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
    if (member && inputRef.current) inputRef.current.focus();
  }, [member]);

  if (!member) return null;

  const expectedText = member.name;
  const canConfirm = confirmText === expectedText && !pending;

  return (
    <Dialog
      open={!!member}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除团队成员</DialogTitle>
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
            <dt className="text-muted-foreground">目标成员</dt>
            <dd className="min-w-0 font-medium break-words">{member.name}</dd>
            <dt className="text-muted-foreground">操作后果</dt>
            <dd className="min-w-0 break-words">
              该成员将从管理列表和官网隐藏；如果仍关联案例，请先解除关联后再删除。
            </dd>
          </dl>
        </div>
        <div className="space-y-1.5 py-2">
          <label className="text-sm font-medium" htmlFor="delete-team-confirm">
            请输入成员姓名 <strong>{expectedText}</strong> 确认删除：
          </label>
          <Input
            ref={inputRef}
            id="delete-team-confirm"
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
