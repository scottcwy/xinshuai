import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import { Plus, Upload } from 'lucide-react';

import type { AdminVideoUploadProgress } from '@/lib/admin-media-video-upload';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { MediaWriteFeedback } from './-media-shared';

export interface MediaUploadInput {
  file: File;
  kind: 'image' | 'video';
  title: string;
  idempotencyKey: string;
}

export function MediaUploadDialog({
  open,
  onOpenChange,
  mutation,
  onRetry,
  onReload,
  onStartUpload,
  videoProgress,
  uploadKind,
  setUploadKind,
  uploadTitle,
  setUploadTitle,
  selectedFile,
  setSelectedFile,
  fileInputRef,
  onClose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mutation: UseMutationResult<unknown, Error, MediaUploadInput>;
  onRetry: () => void;
  onReload: () => void;
  onStartUpload: (input: MediaUploadInput) => void;
  videoProgress: AdminVideoUploadProgress | null;
  uploadKind: 'image' | 'video';
  setUploadKind: Dispatch<SetStateAction<'image' | 'video'>>;
  uploadTitle: string;
  setUploadTitle: Dispatch<SetStateAction<string>>;
  selectedFile: File | null;
  setSelectedFile: Dispatch<SetStateAction<File | null>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onClose: () => void;
}) {
  const progress = videoProgress ?? {
    phase: 'authorizing' as const,
    percent: 0,
  };
  const progressLabel =
    progress.phase === 'authorizing'
      ? '正在准备上传'
      : progress.phase === 'uploading'
        ? '正在上传视频'
        : progress.phase === 'confirming'
          ? '正在确认上传'
          : '处理中';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger className="bg-primary text-primary-foreground hover:bg-primary/80 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium">
        <Plus className="size-4" />
        上传媒体
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>上传媒体</DialogTitle>
          <DialogDescription>
            请选择文件、素材类型和标题；视频处理完成前不能播放或用于发布。
          </DialogDescription>
        </DialogHeader>
        {mutation.error && (
          <MediaWriteFeedback
            error={mutation.error}
            title="上传失败"
            onRetry={onRetry}
            onReload={onReload}
            retrying={mutation.isPending}
          />
        )}
        <div className="space-y-4">
          <Field>
            <FieldLabel htmlFor="media-upload-kind">类型</FieldLabel>
            <Select
              value={uploadKind}
              disabled={mutation.isPending}
              onValueChange={(value) => {
                setUploadKind(value as 'image' | 'video');
                setSelectedFile(null);
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
            >
              <SelectTrigger id="media-upload-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="image">图片</SelectItem>
                <SelectItem value="video">视频</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="media-upload-title">标题</FieldLabel>
            <Input
              id="media-upload-title"
              value={uploadTitle}
              onChange={(event) => setUploadTitle(event.target.value)}
              disabled={mutation.isPending}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="media-upload-file">文件</FieldLabel>
            <Input
              ref={fileInputRef}
              id="media-upload-file"
              type="file"
              accept={
                uploadKind === 'image'
                  ? 'image/jpeg,image/png,image/gif,image/webp'
                  : 'video/mp4,video/webm'
              }
              onChange={(event) =>
                setSelectedFile(event.target.files?.[0] ?? null)
              }
              disabled={mutation.isPending}
            />
          </Field>
        </div>
        {uploadKind === 'video' && mutation.isPending ? (
          <div className="space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-sm">
              <span>视频上传进度</span>
              <span className="text-muted-foreground tabular-nums">
                {progress.percent}%
              </span>
            </div>
            <Progress value={progress.percent} aria-label="视频上传进度" />
            <p className="text-muted-foreground text-xs">{progressLabel}</p>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {mutation.isPending ? '取消上传' : '取消'}
          </Button>
          <Button
            disabled={
              !selectedFile || !uploadTitle.trim() || mutation.isPending
            }
            onClick={() => {
              if (selectedFile)
                onStartUpload({
                  file: selectedFile,
                  kind: uploadKind,
                  title: uploadTitle.trim(),
                  idempotencyKey: crypto.randomUUID(),
                });
            }}
          >
            <Upload className="size-4" />
            {mutation.isPending ? '上传中' : '开始上传'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
