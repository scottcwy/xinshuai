import { cn } from '@/lib/utils';

export function SiteCredit({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border border-neutral-700 bg-neutral-900 px-3.5 py-1.5 text-sm font-medium text-neutral-100',
        className
      )}
    >
      浮光 AIGC
    </span>
  );
}
