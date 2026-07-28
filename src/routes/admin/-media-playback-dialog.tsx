import { useEffect, useRef, useState } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import { ExternalLink, Play } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import { MediaWriteFeedback } from './-media-shared';
import type { AdminMediaAsset } from './-media-types';

function AdminHlsPlayer({ src, title }: { src: string; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let disposed = false;
    let hls: { destroy: () => void } | null = null;
    const handleNativeError = () =>
      setError('视频加载失败，请重新获取临时播放地址。');

    setError(null);
    video.addEventListener('error', handleNativeError);

    video.dataset.playbackEngine = 'hlsjs-loading';
    void import('hls.js')
      .then(({ default: Hls }) => {
        if (disposed) return;
        if (Hls.isSupported()) {
          video.dataset.playbackEngine = 'hlsjs';
          const player = new Hls();
          hls = player;
          player.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) handleNativeError();
          });
          player.loadSource(src);
          player.attachMedia(video);
          return;
        }

        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.dataset.playbackEngine = 'native';
          video.src = src;
          return;
        }

        video.dataset.playbackEngine = 'unsupported';
        setError('当前浏览器不支持 HLS 视频播放。');
      })
      .catch(() => {
        video.dataset.playbackEngine = 'hlsjs-import-error';
        handleNativeError();
      });

    return () => {
      disposed = true;
      video.removeEventListener('error', handleNativeError);
      hls?.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [src]);

  return (
    <div className="space-y-2">
      <video
        ref={videoRef}
        className="aspect-video w-full rounded-md bg-black"
        controls
        playsInline
        preload="metadata"
        aria-label={`播放 ${title}`}
      />
      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}

export function MediaPlaybackDialog({
  playingAsset,
  playbackUrl,
  onOpenChange,
  mutation,
  onReload,
}: {
  playingAsset: AdminMediaAsset | null;
  playbackUrl: string | null;
  onOpenChange: (open: boolean) => void;
  mutation: UseMutationResult<{ manifestUrl: string }, Error, string>;
  onReload: () => void;
}) {
  return (
    <Dialog open={!!playingAsset} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>播放视频</DialogTitle>
          <DialogDescription>
            播放链接仅临时有效，不会长期保存。
          </DialogDescription>
        </DialogHeader>
        {mutation.error && (
          <MediaWriteFeedback
            error={mutation.error}
            title="视频暂时无法播放"
            onRetry={() => playingAsset && mutation.mutate(playingAsset.id)}
            onReload={onReload}
            retrying={mutation.isPending}
          />
        )}
        {!playbackUrl && !mutation.error && (
          <Button
            onClick={() => playingAsset && mutation.mutate(playingAsset.id)}
            disabled={mutation.isPending}
          >
            <Play className="size-4" />
            {mutation.isPending ? '准备中' : '获取播放链接'}
          </Button>
        )}
        {playbackUrl && (
          <div className="space-y-3">
            <AdminHlsPlayer
              src={playbackUrl}
              title={playingAsset?.title || '视频'}
            />
            <a
              className="text-muted-foreground flex items-center gap-2 text-xs break-all underline"
              href={playbackUrl}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink className="size-4 shrink-0" />
              在新窗口打开视频
            </a>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
