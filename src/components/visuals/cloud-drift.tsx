import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';

type CloudDriftProps = {
  className?: string;
  duration?: number;
};

type CloudDriftStyle = CSSProperties & {
  '--cloud-drift-duration': string;
};

export function CloudDrift({ className, duration = 70 }: CloudDriftProps) {
  const resolvedDuration =
    Number.isFinite(duration) && duration > 0 ? duration : 70;
  const style: CloudDriftStyle = {
    '--cloud-drift-duration': `${resolvedDuration}s`,
  };

  return (
    <div
      aria-hidden="true"
      className={cn('mee-about-cloud-drift', className)}
      style={style}
    />
  );
}
