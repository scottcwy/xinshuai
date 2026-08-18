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
  const videoARef = useRef<HTMLVideoElement>(null);
  const videoBRef = useRef<HTMLVideoElement>(null);
  const resolvedDuration =
    Number.isFinite(duration) && duration > 0 ? duration : 70;
  const style: CloudDriftStyle = {
    '--cloud-drift-duration': `${resolvedDuration}s`,
  };

  // Portfolio hero background uses two stacked videos that alternate with a
  // cross-fade, so the loop never hard-cuts and never seeks randomly:
  //   - active video plays forward natively (hardware decode pipeline).
  //   - when it reaches `CROSSFADE_SECONDS` before the end, the idle video
  //     starts from frame 0 and fades in while the active one fades out.
  //   - the hand-off repeats every loop; the only `currentTime` write is
  //     resetting the idle video to 0 (a keyframe, cheap), never a random
  //     seek. Zero seek = no stutter on any device.
  // The packaged clip is NOT seamless (edge-frame PSNR ~15dB), so a plain
  // `loop` would hard-cut; Chromium also rejects negative `playbackRate`, so
  // ping-pong-by-seek was the only reason this component ever stuttered.
  useEffect(() => {
    const videoA = videoARef.current;
    const videoB = videoBRef.current;
    if (!videoA || !videoB || variant !== 'stars') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const CROSSFADE_SECONDS = 1.2;
    let active: HTMLVideoElement = videoA;
    let idle: HTMLVideoElement = videoB;
    let frame = 0;

    const tick = () => {
      if (
        Number.isFinite(active.duration) &&
        active.currentTime >= active.duration - CROSSFADE_SECONDS
      ) {
        idle.currentTime = 0;
        void idle.play().catch(() => {});
        active.classList.remove('is-active');
        idle.classList.add('is-active');
        const nextActive = idle;
        idle = active;
        active = nextActive;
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
            ref={videoARef}
            className="mee-about-stars-drift-media is-active"
            autoPlay
            muted
            playsInline
            preload="auto"
          >
            <source src={PORTFOLIO_VIDEO_SOURCE} type="video/mp4" />
          </video>
          <video
            ref={videoBRef}
            className="mee-about-stars-drift-media"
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
