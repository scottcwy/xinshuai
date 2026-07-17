import { useEffect, useState, type ComponentType } from 'react';
import {
  Activity,
  Clock3,
  GraduationCap,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  XAxis,
  YAxis,
} from 'recharts';

import { cn } from '@/lib/utils';
import { usePointerGlow } from '@/components/motion/reveal';
import { Badge } from '@/components/ui/badge';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { NumberTicker } from '@/components/ui/number-ticker';
import { Skeleton } from '@/components/ui/skeleton';

export type LearningStatusCopy = {
  title: string;
  description: string;
  liveLabel: string;
  activeLabel: string;
  onlineLabel: string;
  shareLabel: string;
  browsingLabel: string;
  signalTitle: string;
  signalDescription: string;
  compositionTitle: string;
  compositionDescription: string;
  syncLabel: string;
  footer: string;
};

export type LearningStatusCardProps = {
  activeLearners: number | string | null | undefined;
  onlineUsers: number | string | null | undefined;
  copy: LearningStatusCopy;
  loading?: boolean;
  className?: string;
};

export type LearningSignalPoint = {
  tick: string;
  active: number;
  online: number;
};

const SIGNAL_SHAPE = [
  0.82, 0.88, 0.86, 0.94, 0.91, 1.02, 0.97, 1.08, 1.03, 1.12, 1.07, 1,
];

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

export function createLearningSignalSeries(
  activeLearners: number,
  onlineUsers: number
): LearningSignalPoint[] {
  const online = parseLearningCount(onlineUsers);
  const requestedActive = parseLearningCount(activeLearners);
  const active = Math.min(requestedActive, online);

  if (requestedActive >= online) {
    return SIGNAL_SHAPE.map((_, index) => ({
      tick: String(index * 5).padStart(2, '0'),
      active: online,
      online,
    }));
  }

  return SIGNAL_SHAPE.map((factor, index) => ({
    tick: String(index * 5).padStart(2, '0'),
    active: Math.min(online, Math.round(active * factor)),
    online,
  }));
}

const chartConfig = {
  active: { label: '正在学习', color: 'var(--learning-purple)' },
  online: { label: '当前在线', color: 'var(--learning-amber)' },
} satisfies ChartConfig;

export function LearningStatusCard({
  activeLearners,
  onlineUsers,
  copy,
  loading = false,
  className,
}: LearningStatusCardProps) {
  const active = parseLearningCount(activeLearners);
  const online = parseLearningCount(onlineUsers);
  const boundedActive = Math.min(active, online);
  const browsing = Math.max(0, online - boundedActive);
  const learningShare = calculateLearningShare(active, online);
  const signalSeries = createLearningSignalSeries(active, online);
  const prefersReducedMotion = usePrefersReducedMotion();
  const pointerGlow = usePointerGlow<HTMLElement>();

  return (
    <section
      aria-label={copy.title}
      {...pointerGlow}
      className={cn(
        'relative isolate w-full overflow-hidden rounded-xl bg-[#0d0a16] text-[#f5f3ff] ring-1 ring-white/10',
        '[--learning-amber:var(--staraigc-amber,#f59e0b)] [--learning-cyan:var(--staraigc-cyan,#2bb8ff)] [--learning-green:var(--staraigc-green,#1a976f)] [--learning-purple:var(--staraigc-purple,#6366f1)]',
        className
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-1 opacity-90 transition-opacity duration-200 motion-reduce:transition-none"
        style={{
          background:
            'radial-gradient(420px circle at var(--motion-pointer-x, 50%) var(--motion-pointer-y, 0%), rgba(255,255,255,0.16), rgba(151,137,255,0.07) 28%, transparent 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-1 h-44 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--learning-purple),transparent_76%),transparent_62%),radial-gradient(ellipse_at_top_right,color-mix(in_srgb,var(--learning-amber),transparent_88%),transparent_55%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-px z-1 h-px bg-linear-to-r from-transparent via-white/75 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[9%] top-0 z-1 h-20 rounded-[50%] bg-white/[0.045] blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-1 h-72 bg-[linear-gradient(112deg,transparent_12%,rgba(255,255,255,0.075)_30%,rgba(166,157,255,0.035)_37%,transparent_52%)]"
      />

      <header className="relative z-10 flex flex-col gap-5 border-b border-white/8 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-7 sm:py-6">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#6f61e8] text-white">
            <Activity aria-hidden="true" className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-[-0.02em] sm:text-xl">
              {copy.title}
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-[#aaa5bd]">
              {copy.description}
            </p>
          </div>
        </div>

        <Badge
          variant="outline"
          className="h-7 gap-2 border-emerald-400/25 bg-emerald-400/8 px-2.5 text-emerald-300"
        >
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-50 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
          </span>
          {copy.liveLabel}
        </Badge>
      </header>

      <div aria-live="polite" className="relative z-10">
        <div className="grid border-b border-white/8 sm:grid-cols-2 xl:grid-cols-[1.6fr_repeat(3,minmax(0,1fr))]">
          <Metric
            icon={Users}
            label={copy.onlineLabel}
            value={online}
            loading={loading}
            accent="purple"
            highlight
          />
          <Metric
            icon={GraduationCap}
            label={copy.activeLabel}
            value={boundedActive}
            loading={loading}
            accent="cyan"
            className="border-t border-white/8 sm:border-t-0 sm:border-l"
          />
          <Metric
            icon={Sparkles}
            label={copy.shareLabel}
            value={learningShare}
            suffix="%"
            decimals={1}
            loading={loading}
            accent="amber"
            className="border-t border-white/8 xl:border-t-0 xl:border-l"
          />
          <Metric
            icon={Radio}
            label={copy.browsingLabel}
            value={browsing}
            loading={loading}
            accent="green"
            className="border-t border-white/8 sm:border-l xl:border-t-0"
          />
        </div>

        <div className="grid xl:grid-cols-[minmax(0,1.75fr)_minmax(16rem,0.75fr)]">
          <div className="min-w-0 px-4 py-5 sm:px-7 sm:py-7 xl:border-r xl:border-white/8">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#eeebff]">
                  {copy.signalTitle}
                </h3>
                <p className="mt-1 text-xs leading-5 text-[#8f899f]">
                  {copy.signalDescription}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#aaa5bd]">
                <ChartKey color="bg-[#7c6df2]" label={copy.activeLabel} />
                <ChartKey color="bg-[#f59e0b]" label={copy.onlineLabel} />
              </div>
            </div>

            {loading ? (
              <Skeleton className="h-[17rem] w-full bg-white/6" />
            ) : (
              <ChartContainer
                config={chartConfig}
                className="aspect-auto h-[17rem] w-full"
                initialDimension={{ width: 720, height: 272 }}
              >
                <AreaChart
                  accessibilityLayer
                  data={signalSeries}
                  margin={{ left: 0, right: 4, top: 10, bottom: 0 }}
                >
                  <defs>
                    <linearGradient
                      id="active-signal"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="var(--learning-purple)"
                        stopOpacity={0.38}
                      />
                      <stop
                        offset="100%"
                        stopColor="var(--learning-purple)"
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    stroke="rgba(255,255,255,0.07)"
                    strokeDasharray="3 5"
                  />
                  <XAxis
                    axisLine={false}
                    dataKey="tick"
                    tickLine={false}
                    tickMargin={12}
                    tickFormatter={(value) => `${value}m`}
                  />
                  <YAxis
                    axisLine={false}
                    domain={[0, Math.max(online, 1)]}
                    tickLine={false}
                    tickMargin={8}
                    width={42}
                    tickFormatter={formatCompactNumber}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        className="border-white/10 bg-[#151020] text-[#f5f3ff] shadow-none"
                        labelFormatter={(value) => `${value} 分钟前`}
                      />
                    }
                  />
                  <Area
                    dataKey="online"
                    type="monotone"
                    stroke="var(--learning-amber)"
                    strokeWidth={1.5}
                    fill="transparent"
                    dot={false}
                    strokeLinecap="round"
                    isAnimationActive={!prefersReducedMotion}
                  />
                  <Area
                    dataKey="active"
                    type="natural"
                    stroke="var(--learning-purple)"
                    strokeWidth={2.5}
                    fill="url(#active-signal)"
                    dot={false}
                    strokeLinecap="round"
                    style={{
                      filter: 'drop-shadow(0 0 7px rgba(124,109,242,0.5))',
                    }}
                    activeDot={{
                      r: 4,
                      fill: '#a69dff',
                      stroke: '#0d0a16',
                      strokeWidth: 3,
                    }}
                    isAnimationActive={!prefersReducedMotion}
                  />
                </AreaChart>
              </ChartContainer>
            )}
          </div>

          <aside className="flex min-w-0 flex-col px-5 py-6 sm:px-7 sm:py-7">
            <div>
              <h3 className="text-sm font-semibold text-[#eeebff]">
                {copy.compositionTitle}
              </h3>
              <p className="mt-1 text-xs leading-5 text-[#8f899f]">
                {copy.compositionDescription}
              </p>
            </div>

            <div className="relative mx-auto mt-5 size-52 max-w-full">
              {loading ? (
                <Skeleton className="size-full rounded-full bg-white/6" />
              ) : (
                <ChartContainer
                  config={chartConfig}
                  className="aspect-square size-full"
                  initialDimension={{ width: 208, height: 208 }}
                >
                  <RadialBarChart
                    data={[
                      {
                        value: learningShare,
                        fill: 'var(--learning-purple)',
                      },
                    ]}
                    startAngle={90}
                    endAngle={-270}
                    innerRadius="74%"
                    outerRadius="100%"
                  >
                    <PolarAngleAxis
                      type="number"
                      domain={[0, 100]}
                      tick={false}
                    />
                    <RadialBar
                      background={{ fill: 'rgba(255,255,255,0.07)' }}
                      cornerRadius={8}
                      dataKey="value"
                      isAnimationActive={!prefersReducedMotion}
                    />
                  </RadialBarChart>
                </ChartContainer>
              )}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-semibold tracking-[-0.03em] tabular-nums">
                  {loading ? '--' : `${learningShare.toFixed(1)}%`}
                </span>
                <span className="mt-1 text-xs text-[#8f899f]">
                  {copy.shareLabel}
                </span>
              </div>
            </div>

            <div className="mt-auto grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-white/8 ring-1 ring-white/8">
              <CompositionValue
                color="bg-[#7c6df2]"
                label={copy.activeLabel}
                value={boundedActive}
              />
              <CompositionValue
                color="bg-[#2bb8ff]"
                label={copy.browsingLabel}
                value={browsing}
              />
            </div>
          </aside>
        </div>
      </div>

      <footer className="relative z-10 flex flex-col gap-2 border-t border-white/8 bg-white/[0.025] px-5 py-3 text-xs text-[#8f899f] sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <span className="flex items-center gap-2">
          <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
          {copy.footer}
        </span>
        <span className="flex items-center gap-1.5 tabular-nums">
          <Clock3 aria-hidden="true" className="size-3.5" />
          {copy.syncLabel}
        </span>
      </footer>
    </section>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  suffix,
  decimals = 0,
  loading,
  accent,
  highlight = false,
  className,
}: {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  value: number;
  suffix?: string;
  decimals?: number;
  loading: boolean;
  accent: 'purple' | 'cyan' | 'amber' | 'green';
  highlight?: boolean;
  className?: string;
}) {
  const accentClasses = {
    purple: 'bg-[#6f61e8]/16 text-[#a69dff]',
    cyan: 'bg-[#2bb8ff]/12 text-[#68caff]',
    amber: 'bg-[#f59e0b]/12 text-[#f8b84e]',
    green: 'bg-[#1a976f]/14 text-[#58cba4]',
  }[accent];

  return (
    <div
      className={cn(
        'relative min-w-0 overflow-hidden px-5 py-5 sm:px-6 sm:py-6',
        highlight &&
          'bg-[radial-gradient(circle_at_15%_0%,rgba(141,131,255,0.2),transparent_62%)] sm:px-7 sm:py-7',
        className
      )}
    >
      {highlight ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-[#b8b1ff]/80 to-transparent"
        />
      ) : null}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <span
          className={cn(
            'truncate font-medium text-[#9993aa]',
            highlight ? 'text-sm text-[#bcb6d3]' : 'text-xs'
          )}
        >
          {label}
        </span>
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-lg',
            accentClasses
          )}
        >
          <Icon aria-hidden={true} className="size-4" />
        </span>
      </div>
      <div className="relative z-10 mt-5 flex min-h-10 items-end gap-1.5">
        {loading ? (
          <Skeleton className="h-9 w-28 bg-white/6" />
        ) : (
          <>
            <NumberTicker
              value={value}
              decimalPlaces={decimals}
              className={cn(
                'leading-none font-semibold tracking-[-0.035em] text-[#f7f5ff]',
                highlight ? 'text-5xl sm:text-6xl' : 'text-3xl sm:text-4xl'
              )}
            />
            {suffix ? (
              <span className="pb-0.5 text-lg font-medium text-[#aaa5bd]">
                {suffix}
              </span>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function ChartKey({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn('size-2 rounded-full', color)} />
      {label}
    </span>
  );
}

function CompositionValue({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: number;
}) {
  return (
    <div className="bg-[#110d1b] px-3 py-3.5">
      <span className="flex items-center gap-1.5 text-[11px] text-[#8f899f]">
        <span
          aria-hidden="true"
          className={cn('size-1.5 rounded-full', color)}
        />
        {label}
      </span>
      <span className="mt-1.5 block text-sm font-semibold text-[#e9e5f8] tabular-nums">
        {value.toLocaleString()}
      </span>
    </div>
  );
}

function formatCompactNumber(value: number): string {
  return Intl.NumberFormat('zh-CN', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mediaQuery.matches);
    update();
    mediaQuery.addEventListener('change', update);
    return () => mediaQuery.removeEventListener('change', update);
  }, []);

  return reduced;
}
