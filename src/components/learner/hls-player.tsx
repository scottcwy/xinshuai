import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Hls from 'hls.js';
import { AlertTriangle, LoaderCircle, RotateCcw } from 'lucide-react';

import { ApiError, apiPost } from '@/lib/api-client';
import {
  createProgressSaveQueue,
  shouldFlushKeepalivePosition,
  shouldRenewNativePlayback,
  shouldRenewPlaybackToken,
  shouldScheduleProgressSave,
  type PlaybackAuthorization,
  type ProgressSaveOptions,
} from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';

/** R7：播放器「正在准备视频」阶段的状态级看门狗（SPC R7）。 */
const VIDEO_PREPARE_TIMEOUT_MS = 30_000;

type PlaybackState =
  | 'authorizing'
  | 'ready'
  | 'renewing'
  | 'unsupported'
  | 'error';

export function HlsLessonPlayer({
  lessonId,
  initialPosition = 0,
  onSavePosition,
  onSyncError,
}: {
  lessonId: string;
  initialPosition?: number;
  onSavePosition: (
    positionSeconds: number,
    options?: { keepalive?: boolean }
  ) => Promise<void>;
  onSyncError?: (error: unknown) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const queryClient = useQueryClient();
  // 播放 token 缓存（spec §2.1-3）：key ['learner-playback-token', lessonId]，
  // staleTime = token 过期前 60s，页面重挂载命中缓存不再重复请求。
  const playbackQuery = useQuery({
    queryKey: ['learner-playback-token', lessonId],
    queryFn: () =>
      apiPost<PlaybackAuthorization>(
        `/api/me/lessons/${lessonId}/playback-token`
      ),
    staleTime: (q) => {
      const data = q.state.data as PlaybackAuthorization | undefined;
      if (!data?.expiresAt) return 0;
      const expires = Date.parse(data.expiresAt);
      if (!Number.isFinite(expires)) return 0;
      return Math.max(0, expires - Date.now() - 60_000);
    },
    retry: false,
  });
  const onSavePositionRef = useRef(onSavePosition);
  onSavePositionRef.current = onSavePosition;
  const onSyncErrorRef = useRef(onSyncError);
  onSyncErrorRef.current = onSyncError;
  const progressQueueRef = useRef<ReturnType<
    typeof createProgressSaveQueue
  > | null>(null);
  if (!progressQueueRef.current) {
    progressQueueRef.current = createProgressSaveQueue((position, options) =>
      onSavePositionRef.current(position, options)
    );
  }
  const positionRef = useRef(Math.max(0, initialPosition));
  const hasPlaybackStartedRef = useRef(false);
  const lastSavedAtRef = useRef<number | null>(null);
  const lastKeepalivePositionRef = useRef<number | null>(null);
  const renewalCountRef = useRef(0);
  const requestIdRef = useRef(0);
  const [authorization, setAuthorization] =
    useState<PlaybackAuthorization | null>(null);
  const [state, setState] = useState<PlaybackState>('authorizing');
  const [message, setMessage] = useState('');

  const flushPosition = useCallback(async (options?: ProgressSaveOptions) => {
    const video = videoRef.current;
    const duration = Number.isFinite(video?.duration)
      ? Math.floor(video?.duration ?? 0)
      : null;
    const raw = Math.max(
      0,
      Math.floor(video?.currentTime ?? positionRef.current)
    );
    const position = duration && duration > 0 ? Math.min(raw, duration) : raw;
    positionRef.current = position;
    const periodic = !options?.keepalive;
    if (
      options?.keepalive &&
      !shouldFlushKeepalivePosition(lastKeepalivePositionRef.current, position)
    ) {
      return;
    }
    if (periodic) {
      lastSavedAtRef.current = Date.now();
    } else {
      lastKeepalivePositionRef.current = position;
    }
    try {
      await progressQueueRef.current?.enqueue(position, options);
    } catch (error) {
      onSyncErrorRef.current?.(error);
    }
  }, []);

  const authorize = useCallback(
    async (renewing = false) => {
      const requestId = ++requestIdRef.current;
      setState(renewing ? 'renewing' : 'authorizing');
      setMessage('');
      try {
        const next = await apiPost<PlaybackAuthorization>(
          `/api/me/lessons/${lessonId}/playback-token`
        );
        if (requestId !== requestIdRef.current) return;
        // renewal / 手动重试结果写回缓存（spec §2.1-3）。
        queryClient.setQueryData(['learner-playback-token', lessonId], next);
        setAuthorization(next);
      } catch (error) {
        if (requestId !== requestIdRef.current) return;
        setState('error');
        setMessage(
          error instanceof ApiError && error.code === 'MEDIA_NOT_READY'
            ? '视频正在准备，请稍后再试。'
            : error instanceof ApiError &&
                error.code === 'COURSE_ACCESS_REQUIRED'
              ? '当前课程访问资格已结束。'
              : '暂时无法获取视频播放授权。'
        );
      }
    },
    [lessonId, queryClient]
  );

  useEffect(() => {
    renewalCountRef.current = 0;
    hasPlaybackStartedRef.current = false;
    positionRef.current = Math.max(0, initialPosition);
    lastSavedAtRef.current = null;
    lastKeepalivePositionRef.current = null;
    setAuthorization(null);
    return () => {
      requestIdRef.current += 1;
      setAuthorization(null);
    };
    // 仅随 lessonId 重置（与旧 authorize 依赖等价）；initialPosition 变化不打断播放。
  }, [lessonId]);

  // 初始授权由 React Query 缓存驱动：命中缓存直接使用，过期/未命中自动 refetch。
  // 有数据优先：已有 token 时后台 refetch 失败不得把播放中的视频盖成错误态
  // （TanStack Query 在 hasData 时 refetch 失败仍置 isError，审核 P1-2）；
  // manifestUrl 未变化时保留旧授权对象，避免成功 refetch 重建播放器打断播放。
  useEffect(() => {
    if (playbackQuery.data) {
      setAuthorization((current) =>
        current && current.manifestUrl === playbackQuery.data.manifestUrl
          ? current
          : playbackQuery.data
      );
    } else if (playbackQuery.isPending) {
      setState('authorizing');
      setMessage('');
    } else if (playbackQuery.isError) {
      setState('error');
      const error = playbackQuery.error;
      setMessage(
        error instanceof ApiError && error.code === 'MEDIA_NOT_READY'
          ? '视频正在准备，请稍后再试。'
          : error instanceof ApiError && error.code === 'COURSE_ACCESS_REQUIRED'
            ? '当前课程访问资格已结束。'
            : '暂时无法获取视频播放授权。'
      );
    }
  }, [
    playbackQuery.isPending,
    playbackQuery.isError,
    playbackQuery.error,
    playbackQuery.data,
  ]);

  // R7：authorizing 阶段超过 30s 未就绪 → 进入失败态并提供重试。
  useEffect(() => {
    if (state !== 'authorizing') return;
    const timer = setTimeout(() => {
      setState('error');
      setMessage(m['learner.player.prepare_timeout']());
    }, VIDEO_PREPARE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    if (hasPlaybackStartedRef.current) return;

    const nextPosition = Math.max(0, initialPosition);
    positionRef.current = nextPosition;
    const video = videoRef.current;
    if (!video || video.readyState < 1) return;

    const duration = Number.isFinite(video.duration)
      ? Math.floor(video.duration)
      : 0;
    video.currentTime =
      duration > 0 ? Math.min(nextPosition, duration) : nextPosition;
  }, [initialPosition]);

  useEffect(() => {
    const video = videoRef.current;
    const manifestUrl = authorization?.manifestUrl;
    if (!video || !manifestUrl) return;

    let hls: Hls | null = null;
    let nativeMode = false;
    let disposed = false;
    let handleNativeError: (() => void) | null = null;

    const renewOnce = (status?: number) => {
      const error = {
        status,
        code: status === 400 ? 'PLAYBACK_TOKEN_INVALID' : undefined,
      };
      if (!shouldRenewPlaybackToken(renewalCountRef.current, error)) {
        setState('error');
        setMessage('视频授权已失效，自动重试后仍无法播放。');
        return;
      }
      renewalCountRef.current += 1;
      void flushPosition().finally(() => {
        if (!disposed) void authorize(true);
      });
    };

    const setInitialPosition = () => {
      const duration = Number.isFinite(video.duration)
        ? Math.floor(video.duration)
        : 0;
      video.currentTime =
        duration > 0
          ? Math.min(positionRef.current, duration)
          : positionRef.current;
      lastSavedAtRef.current = Date.now();
      setState('ready');
    };

    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(manifestUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, setInitialPosition);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        const response = data.response as { code?: number } | undefined;
        const status = response?.code;
        if (status === 400 || status === 403) {
          renewOnce(status);
          return;
        }
        setState('error');
        setMessage('视频加载失败，小节文字、作业和完成操作仍可使用。');
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      nativeMode = true;
      video.src = manifestUrl;
      video.addEventListener('loadedmetadata', setInitialPosition, {
        once: true,
      });
      handleNativeError = () => {
        const mediaErrorCode = video.error?.code;
        if (
          shouldRenewNativePlayback(renewalCountRef.current, mediaErrorCode)
        ) {
          renewOnce(403);
          return;
        }
        setState('error');
        setMessage(
          mediaErrorCode === 2
            ? '视频授权已失效，自动重试后仍无法播放。'
            : '视频加载失败，小节文字、作业和完成操作仍可使用。'
        );
      };
      video.addEventListener('error', handleNativeError);
    } else {
      setState('unsupported');
      setMessage('当前浏览器不支持此视频格式。');
    }

    const saveDuringPlayback = () => {
      positionRef.current = Math.max(0, Math.floor(video.currentTime));
      if (
        shouldScheduleProgressSave({
          lastSavedAt: lastSavedAtRef.current,
          now: Date.now(),
          saving: progressQueueRef.current?.isPending ?? false,
        })
      ) {
        void flushPosition();
      }
    };
    const markPlaybackStarted = () => {
      hasPlaybackStartedRef.current = true;
    };
    const saveOnPause = () => void flushPosition();
    const saveOnPageHide = () => void flushPosition({ keepalive: true });
    video.addEventListener('timeupdate', saveDuringPlayback);
    video.addEventListener('play', markPlaybackStarted);
    video.addEventListener('pause', saveOnPause);
    window.addEventListener('pagehide', saveOnPageHide);

    return () => {
      disposed = true;
      void flushPosition({ keepalive: true });
      video.removeEventListener('timeupdate', saveDuringPlayback);
      video.removeEventListener('play', markPlaybackStarted);
      video.removeEventListener('pause', saveOnPause);
      video.removeEventListener('loadedmetadata', setInitialPosition);
      if (handleNativeError) {
        video.removeEventListener('error', handleNativeError);
      }
      window.removeEventListener('pagehide', saveOnPageHide);
      if (hls) hls.destroy();
      if (nativeMode) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [authorization?.manifestUrl, lessonId]);

  return (
    <div className="learner-page__video overflow-hidden">
      <div className="relative aspect-video">
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          className="size-full bg-black object-contain"
          aria-label="课程视频播放器"
        />
        {state === 'authorizing' || state === 'renewing' ? (
          <div
            role="status"
            className="absolute inset-0 grid place-items-center bg-[rgba(13,15,17,0.88)] text-sm text-[var(--learner-body)]"
          >
            <span className="flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
              {state === 'renewing'
                ? m['learner.player.renewing']()
                : m['learner.player.preparing']()}
            </span>
          </div>
        ) : null}
        {state === 'error' || state === 'unsupported' ? (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center bg-[rgba(13,15,17,0.94)] p-6 text-center"
          >
            <AlertTriangle className="size-6 text-[var(--learner-accent)]" />
            <p className="mt-3 max-w-md text-sm leading-6 break-words text-[var(--learner-body)]">
              {message}
            </p>
            {state === 'error' ? (
              <button
                type="button"
                onClick={() => void authorize(false)}
                className="mt-4 inline-flex items-center gap-1 rounded-md border border-[var(--learner-border)] px-3 py-1.5 text-xs text-[var(--learner-body)] hover:bg-[var(--learner-surface-raised)]"
              >
                <RotateCcw className="size-3" /> {m['learner.player.retry']()}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-[var(--learner-border-subtle)] bg-[var(--learner-surface-muted)] px-3 text-xs text-[var(--learner-muted)]">
        <span>{state === 'ready' ? '播放位置会自动同步' : '安全播放'}</span>
        {state === 'error' ? (
          <span className="inline-flex items-center gap-1">
            <RotateCcw className="size-3" />
            已尝试自动恢复
          </span>
        ) : null}
      </div>
    </div>
  );
}
