import type { Dispatch, SetStateAction } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { MediaWriteFeedback } from './-media-shared';
import type { AdminMediaAsset } from './-media-types';

export function MediaEditDialog({
  editingAsset,
  onClose,
  title,
  setTitle,
  mutation,
  onRetry,
  onReload,
}: {
  editingAsset: AdminMediaAsset | null;
  onClose: () => void;
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  mutation: UseMutationResult<void, Error, { id: string; title: string }>;
  onRetry: () => void;
  onReload: () => void;
}) {
  return (
    <Dialog open={!!editingAsset} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>编辑媒体标题</DialogTitle>
        </DialogHeader>
        {mutation.error && (
          <MediaWriteFeedback
            error={mutation.error}
            title="保存失败"
            onRetry={onRetry}
            onReload={onReload}
            retrying={mutation.isPending}
          />
        )}
        <Field>
          <FieldLabel htmlFor="media-edit-title">标题</FieldLabel>
          <Input
            id="media-edit-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={mutation.isPending}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button
            disabled={!title.trim() || mutation.isPending}
            onClick={() =>
              editingAsset &&
              mutation.mutate({
                id: editingAsset.id,
                title: title.trim(),
              })
            }
          >
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MediaDeleteDialog({
  asset,
  confirmText,
  onConfirmTextChange,
  pending,
  onConfirm,
  onCancel,
  error,
  onRetry,
  onReload,
}: {
  asset: AdminMediaAsset | null;
  confirmText: string;
  onConfirmTextChange: (value: string) => void;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  error: Error | null;
  onRetry: () => void;
  onReload: () => void;
}) {
  if (!asset) return null;
  const canConfirm = confirmText === asset.title && !pending;
  return (
    <Dialog open={!!asset} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除媒体资产</DialogTitle>
          <DialogDescription>
            删除会隐藏该素材；如果仍被课程、案例、站点内容或其他业务使用，或仍在处理中，请先解除使用关系或等待处理完成。
          </DialogDescription>
        </DialogHeader>
        {error && (
          <MediaWriteFeedback
            error={error}
            title="删除失败"
            onRetry={onRetry}
            onReload={onReload}
            retrying={pending}
          />
        )}
        <div className="bg-destructive/5 border-destructive/30 flex gap-3 rounded-md border p-3 text-sm">
          <AlertTriangle className="text-destructive size-4 shrink-0" />
          <p className="break-words">
            目标素材：{asset.title}
            <br />
            后果：素材不再出现在媒体列表中；正在使用的素材不会被删除。
          </p>
        </div>
        <Field>
          <FieldLabel htmlFor="media-delete-confirm">
            请输入资产标题确认
          </FieldLabel>
          <Input
            id="media-delete-confirm"
            value={confirmText}
            onChange={(event) => onConfirmTextChange(event.target.value)}
            placeholder={asset.title}
          />
        </Field>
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

export function MediaCancelProcessingDialog({
  asset,
  pending,
  onConfirm,
  onCancel,
  error,
  onRetry,
  onReload,
}: {
  asset: AdminMediaAsset | null;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  error: Error | null;
  onRetry: () => void;
  onReload: () => void;
}) {
  if (!asset) return null;
  return (
    <Dialog open={!!asset} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>取消处理</DialogTitle>
          <DialogDescription>
            将停止转码并删除源文件，素材状态变为「已取消」；取消后不会自动重试。
          </DialogDescription>
        </DialogHeader>
        {error && (
          <MediaWriteFeedback
            error={error}
            title="取消失败"
            onRetry={onRetry}
            onReload={onReload}
            retrying={pending}
          />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            返回
          </Button>
          <Button variant="destructive" disabled={pending} onClick={onConfirm}>
            确认取消
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
