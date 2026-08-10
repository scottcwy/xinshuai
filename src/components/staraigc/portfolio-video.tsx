import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, LoaderCircle, Play } from 'lucide-react';

import { ApiError, apiPost } from '@/lib/api-client';
import type { PublicPortfolioPlayback } from '@/lib/staraigc-public-content';

type PlaybackState = 'authorizing' | 'ready' | 'unsupported' | 'error';

export function PortfolioVideo({ caseId }: { caseId: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [manifestUrl, setManifestUrl] = useState<string | null>(null);
  const [state, setState] = useState<PlaybackState>('authorizing');
  const [message, setMessage] = useState('');
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const handlePlay = () => setPlaying(true);
    const handlePause = () => setPlaying(false);
    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    return () => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    setState('authorizing');
    setMessage('');
    setManifestUrl(null);

    apiPost<PublicPortfolioPlayback>(
      `/api/public/portfolio/${caseId}/playback-token`
    )
      .then((result) => {
        if (disposed) return;
        setManifestUrl(result.manifestUrl);
        setState('ready');
      })
      .catch((error) => {
        if (disposed) return;
        setState('error');
        setMessage(
          error instanceof ApiError && error.code === 'MEDIA_NOT_READY'
            ? '视频正在准备，请稍后再试。'
            : '暂时无法获取视频播放授权。'
        );
      });

    return () => {
      disposed = true;
    };
  }, [caseId]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !manifestUrl) return;

    let disposed = false;
    let hls: { destroy: () => void } | null = null;
    const handleNativeError = () => {
      if (disposed) return;
      setState('error');
      setMessage('视频加载失败，请刷新页面重试。');
    };

    setState('ready');
    video.addEventListener('error', handleNativeError);

    void import('hls.js')
      .then(({ default: Hls }) => {
        if (disposed) return;
        if (Hls.isSupported()) {
          const player = new Hls();
          hls = player;
          player.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !disposed) handleNativeError();
          });
          player.loadSource(manifestUrl);
          player.attachMedia(video);
          return;
        }
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = manifestUrl;
          return;
        }
        setState('unsupported');
        setMessage('当前浏览器不支持此视频格式。');
      })
      .catch(() => {
        if (disposed) return;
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
  }, [manifestUrl]);

  const handlePlayClick = () => {
    void videoRef.current?.play().catch(() => {
      // Keep the overlay when playback is blocked; native controls remain usable.
    });
  };

  return (
    <div className="staraigc-detail-video">
      <div className="relative aspect-video">
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          className="size-full bg-black object-contain"
          aria-label="案例视频播放器"
        />
        {state === 'ready' && !playing ? (
          <button
            type="button"
            className="staraigc-video-play"
            aria-label="播放案例视频"
            onClick={handlePlayClick}
          >
            <span>
              <Play fill="currentColor" aria-hidden="true" />
            </span>
          </button>
        ) : null}
        {state === 'authorizing' ? (
          <div
            role="status"
            className="staraigc-video-overlay grid place-items-center"
          >
            <span className="flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
              正在准备视频
            </span>
          </div>
        ) : null}
        {state === 'error' || state === 'unsupported' ? (
          <div
            role="alert"
            className="staraigc-video-overlay flex flex-col items-center justify-center gap-3 p-6 text-center"
          >
            <AlertTriangle className="size-6" aria-hidden="true" />
            <p>{message}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
