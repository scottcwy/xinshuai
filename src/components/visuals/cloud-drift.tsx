import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';

export type DriftVariant = 'cloud' | 'stars' | 'ocean';

const DRIFT_CLASS: Record<DriftVariant, string> = {
  cloud: 'mee-about-cloud-drift',
  stars: 'mee-about-stars-drift',
  ocean: 'mee-about-ocean-drift',
};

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
  const resolvedDuration =
    Number.isFinite(duration) && duration > 0 ? duration : 70;
  const style: CloudDriftStyle = {
    '--cloud-drift-duration': `${resolvedDuration}s`,
  };

  return (
    <div
      aria-hidden="true"
      className={cn(DRIFT_CLASS[variant], className)}
      style={style}
    />
  );
}
