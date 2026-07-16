import { Activity, GraduationCap, Users } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { NumberTicker } from '@/components/ui/number-ticker';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';

export type LearningStatusCopy = {
  title: string;
  description: string;
  liveLabel: string;
  activeLabel: string;
  onlineLabel: string;
  shareLabel: string;
  footer: string;
};

export type LearningStatusCardProps = {
  activeLearners: number | string | null | undefined;
  onlineUsers: number | string | null | undefined;
  copy: LearningStatusCopy;
  loading?: boolean;
  className?: string;
};

export function parseLearningCount(
  value: number | string | null | undefined,
  fallback = 0
): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return Math.max(0, Math.trunc(fallback));
  return Math.max(0, Math.trunc(parsed));
}

export function calculateLearningShare(
  activeLearners: number,
  onlineUsers: number
): number {
  if (onlineUsers <= 0) return 0;
  return Math.min(100, Math.max(0, (activeLearners / onlineUsers) * 100));
}

export function LearningStatusCard({
  activeLearners,
  onlineUsers,
  copy,
  loading = false,
  className,
}: LearningStatusCardProps) {
  const active = parseLearningCount(activeLearners);
  const online = parseLearningCount(onlineUsers);
  const learningShare = calculateLearningShare(active, online);

  return (
    <Card
      className={cn(
        'bg-card/95 ring-foreground/15 relative isolate w-full overflow-hidden shadow-2xl shadow-black/20',
        className
      )}
    >
      <div
        aria-hidden="true"
        className="via-primary/70 pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent to-transparent"
      />
      <CardHeader className="gap-2 sm:px-6">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Activity aria-hidden="true" className="text-primary" />
          {copy.title}
        </CardTitle>
        <CardDescription>{copy.description}</CardDescription>
        <CardAction>
          <Badge variant="outline" className="gap-1.5 pr-2.5">
            <span className="relative flex size-2" aria-hidden="true">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
            </span>
            {copy.liveLabel}
          </Badge>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-5 sm:px-6">
        <div className="grid min-h-36 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-0">
          <Metric
            icon={GraduationCap}
            label={copy.activeLabel}
            value={active}
            loading={loading}
            className="sm:pr-6"
          />
          <Metric
            icon={Users}
            label={copy.onlineLabel}
            value={online}
            loading={loading}
            className="border-border/60 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6"
          />
        </div>

        <Separator />

        <div className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-muted-foreground text-xs font-medium">
                {copy.shareLabel}
              </span>
              <span className="text-sm font-medium">
                {online > 0 ? `${learningShare.toFixed(1)}%` : '0.0%'}
              </span>
            </div>
            <span className="text-muted-foreground text-xs tabular-nums">
              {active.toLocaleString()} / {online.toLocaleString()}
            </span>
          </div>
          <Progress value={learningShare} className="h-1.5" />
        </div>
      </CardContent>

      <CardFooter className="text-muted-foreground gap-2 text-xs sm:px-6">
        <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
        {copy.footer}
      </CardFooter>
    </Card>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  loading,
  className,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  loading: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn('flex min-w-0 flex-col justify-between gap-6', className)}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground truncate text-sm font-medium">
          {label}
        </span>
        <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
          <Icon aria-hidden="true" />
        </span>
      </div>
      <div className="min-h-12">
        {loading ? (
          <span className="text-muted-foreground text-3xl font-semibold tabular-nums">
            --
          </span>
        ) : (
          <NumberTicker
            value={value}
            className="text-4xl leading-none font-semibold tracking-normal sm:text-5xl"
          />
        )}
      </div>
    </div>
  );
}
