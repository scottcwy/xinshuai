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
  // Reverse seeks by real elapsed time, keeping 1x speed even when seek
  // frames are throttled (e.g. background tabs, software decoding).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || variant !== 'stars') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let reverse = false;
    let lastTickAt = performance.now();
    let frame = 0;

    const tick = () => {
      const now = performance.now();
      const elapsed = (now - lastTickAt) / 1000;
      lastTickAt = now;

      if (reverse) {
        const nextTime = Math.max(0, video.currentTime - elapsed);
        video.currentTime = nextTime;
        if (nextTime <= 0) {
          reverse = false;
          video.currentTime = 0;
          void video.play().catch(() => {});
        }
      } else if (
        video.ended ||
        (Number.isFinite(video.duration) &&
          video.currentTime >= video.duration - 0.05)
      ) {
        reverse = true;
        video.pause();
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
            preload="metadata"
          >
            <source src={PORTFOLIO_VIDEO_SOURCE} type="video/mp4" />
          </video>
          <div className="mee-about-stars-drift-overlay" />
        </>
      ) : null}
    </div>
  );
}
