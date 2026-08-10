import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { usePublicSiteConfig } from '@/lib/staraigc-public-content';
import { cn } from '@/lib/utils';

// Cosmic glass auth shell — the shared visual layer behind every auth page.
// Replicates the MeeAI login atmosphere: deep-space backdrop with drifting
// stars, breathing amber/indigo glows and a frosted card that tilts toward
// the pointer. All chrome lives in globals.css under the `mee-auth-*`
// namespace; pages only compose these pieces around their forms.

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="mee-auth-shell">
      <div className="mee-auth-backdrop" aria-hidden="true">
        <div className="mee-auth-stars" />
        <div className="mee-auth-orb mee-auth-orb--amber" />
        <div className="mee-auth-orb mee-auth-orb--indigo" />
      </div>
      {children}
    </div>
  );
}

// Glass card with pointer-follow tilt. Writes the transform through a ref so
// pointermove never triggers a React render; falls back to a static card on
// touch devices and under prefers-reduced-motion.
export function AuthCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const hoverQuery = window.matchMedia('(hover: hover)');
    if (motionQuery.matches || !hoverQuery.matches) return;

    const MAX_TILT_DEG = 5;
    const onPointerMove = (event: PointerEvent) => {
      const rect = card.getBoundingClientRect();
      const offsetX =
        (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const offsetY =
        (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      card.style.transform = `rotateY(${(offsetX * MAX_TILT_DEG).toFixed(
        2
      )}deg) rotateX(${(-offsetY * MAX_TILT_DEG).toFixed(2)}deg)`;
    };
    const onPointerLeave = () => {
      card.style.transform = '';
    };

    card.addEventListener('pointermove', onPointerMove);
    card.addEventListener('pointerleave', onPointerLeave);
    return () => {
      card.removeEventListener('pointermove', onPointerMove);
      card.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <div className="mee-auth-perspective">
      <div
        ref={cardRef}
        className={cn('mee-auth-card mee-auth-rise', className)}
      >
        {children}
      </div>
    </div>
  );
}

export function AuthBrand({ appName }: { appName: string }) {
  const siteConfig = usePublicSiteConfig();
  return (
    <div className="mee-auth-brand">
      <Link href="/" className="mee-auth-brand__logo" aria-label={appName}>
        <img
          src={siteConfig.data?.logoImage?.url ?? '/logo.png'}
          alt=""
          height={44}
          width={44}
          loading="lazy"
          decoding="async"
        />
      </Link>
      <p className="mee-auth-brand__name">{appName}</p>
    </div>
  );
}

// Amber status pill with a pulsing dot — the reference's "Encrypted Session"
// badge, carrying plain localized copy instead of sci-fi wording.
export function AuthBadge({ children }: { children: ReactNode }) {
  return (
    <span className="mee-auth-badge">
      <span className="mee-auth-badge__dot" aria-hidden="true" />
      {children}
    </span>
  );
}

// Form-level error alert styled for the dark glass card.
export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div className="mee-auth-error" role="alert">
      {children}
    </div>
  );
}

// Full-width frosted submit button with the reference's hover icon shift.
export function AuthSubmitButton({
  disabled,
  children,
}: {
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="submit" className="mee-auth-submit" disabled={disabled}>
      {children}
      <ArrowRight className="mee-auth-submit__icon" aria-hidden="true" />
    </button>
  );
}
