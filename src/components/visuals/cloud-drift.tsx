import { useEffect, useRef, type CSSProperties } from 'react';

import { cn } from '@/lib/utils';

export type DriftVariant = 'cloud' | 'stars' | 'ocean';

const DRIFT_CLASS: Record<DriftVariant, string> = {
  cloud: 'mee-about-cloud-drift',
  stars: 'mee-about-stars-drift',
  ocean: 'mee-about-ocean-drift',
};

const PORTFOLIO_VIDEO_SOURCE = '/meeai-index2/portfolio-hero.mp4';

type CloudDriftProps = {
  className?: string;
  duration?: number;
  variant?: DriftVariant;
};

type CloudDriftStyle = CSSProperties & {
  '--cloud-drift-duration': string;
};

export function CloudDrift({
  className,
  duration = 70,
  variant = 'cloud',
}: CloudDriftProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const resolvedDuration =
    Number.isFinite(duration) && duration > 0 ? duration : 70;
  const style: CloudDriftStyle = {
    '--cloud-drift-duration': `${resolvedDuration}s`,
  };

  // Portfolio hero video plays forward, then reverses back to the start
  // (ping-pong) so the background never hard-cuts to the first frame.
  //
  // Why not simpler alternatives:
  // - `loop` would hard-cut: the packaged clip is NOT seamless (first/last
  //   frames differ a lot), verified via PSNR of edge frames.
  // - negative `playbackRate` is rejected by Chromium (NotSupportedError).
  //
  // Reverse is therefore done with seek steps. To keep it smooth we never
  // issue a second seek while one is in flight (`seekPending`), and step one
  // video frame (25fps source => 40ms) at a time instead of seeking by real
  // elapsed time; elapsed-time seeks jump multiple frames when decoding lags
  // and look stuttery. The packaged asset is transcoded with a 1s keyframe
  // interval so each seek decodes from a nearby keyframe.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || variant !== 'stars') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const FRAME_MS = 40; // source is 25fps, step one frame every 40ms
    let reverse = false;
    let reverseTarget = 0;
    let lastStepAt = 0;
    let frame = 0;

    const tick = (now: number) => {
      if (reverse) {
        if (now - lastStepAt >= FRAME_MS) {
          lastStepAt = now;
          reverseTarget = Math.max(0, reverseTarget - FRAME_MS / 1000);
          // Setting currentTime does not queue: the media element seeks to
          // the latest assigned value, so a slow decode drops frames instead
          // of piling up seeks, and the reverse stays at 1x wall-clock speed.
          video.currentTime = reverseTarget;
          if (reverseTarget <= 0) {
            reverse = false;
            video.currentTime = 0;
            void video.play().catch(() => {});
          }
        }
      } else if (
        video.ended ||
        (Number.isFinite(video.duration) &&
          video.currentTime >= video.duration - 0.05)
      ) {
        reverse = true;
        video.pause();
        reverseTarget = video.duration;
        lastStepAt = now;
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [variant]);

  return (
    <div
      aria-hidden="true"
      className={cn(DRIFT_CLASS[variant], className)}
      style={style}
    >
      {variant === 'stars' ? (
        <>
          <video
            ref={videoRef}
            className="mee-about-stars-drift-media"
            autoPlay
            muted
            playsInline
            preload="auto"
          >
            <source src={PORTFOLIO_VIDEO_SOURCE} type="video/mp4" />
          </video>
          <div className="mee-about-stars-drift-overlay" />
        </>
      ) : null}
    </div>
  );
}
