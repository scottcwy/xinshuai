import { ArrowUpRight, CalendarDays, Newspaper } from 'lucide-react';

import { useLatestAiHotPosts } from '@/hooks/use-latest-ai-hot-posts';
import { useStableHeight } from '@/hooks/use-stable-height';

/** 前端二次校验：href 只允许 http(s)，防后端异常数据把危险协议带进 DOM。
 * 与后端 feed.ts isHttpUrl 同一逻辑（双保险），改动需两端同步。 */
function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatPublishedAt(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return null;
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * 「今日 AI 资讯」展板：展示最新三条资讯。
 * 常驻渲染并预留高度：加载中显示骨架，空数据显示紧凑空态，
 * 避免数据到达时整块插入导致下方内容布局位移（CLS）。
 */
export function AiNewsBoard() {
  const stable = useStableHeight();
  const postsQuery = useLatestAiHotPosts();
  const posts = (postsQuery.data ?? [])
    .filter((post) => post.url && isSafeExternalUrl(post.url))
    .slice(0, 3);

  return (
    <section aria-label="今日 AI 资讯" className="pb-16">
      <div className="staraigc-glass relative overflow-hidden p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 left-1/2 h-56 w-2/3 -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(126,76,255,0.38),transparent_72%)] blur-2xl"
        />
        <div className="relative flex flex-col gap-6 sm:gap-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Newspaper
                className="size-5 text-[var(--staraigc-cyan)]"
                aria-hidden="true"
              />
              <h2 className="text-xl font-bold text-white sm:text-2xl">
                今日 AI 资讯
              </h2>
            </div>
          </div>

          <div ref={stable.ref} style={stable.style}>
            {postsQuery.isPending ? (
              <div
                className="grid gap-6"
                role="status"
                aria-label="正在加载今日 AI 资讯"
              >
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="space-y-2">
                    <div className="h-5 w-3/4 animate-pulse rounded bg-white/10" />
                    <div className="h-4 w-full animate-pulse rounded bg-white/10" />
                    <div className="h-4 w-2/3 animate-pulse rounded bg-white/10" />
                  </div>
                ))}
              </div>
            ) : posts.length > 0 ? (
              <div className="grid gap-6">
                {posts.map((post) => {
                  const publishedAt = formatPublishedAt(post.publishedAt);

                  return (
                    <a
                      key={post.id}
                      href={post.url}
                      target="_blank"
                      rel="noreferrer"
                      className="group block min-w-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h3 className="text-lg font-bold break-words text-white sm:text-xl">
                          {post.title}
                        </h3>
                        {publishedAt && (
                          <span className="staraigc-muted inline-flex shrink-0 items-center gap-1.5 text-xs">
                            <CalendarDays
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            {publishedAt}
                          </span>
                        )}
                      </div>
                      {post.description ? (
                        <p className="staraigc-muted mt-3 text-sm leading-6 break-words sm:text-base sm:leading-7">
                          {post.description}
                        </p>
                      ) : null}
                      <span className="staraigc-text-link group-hover:underline">
                        阅读全文
                        <ArrowUpRight aria-hidden="true" />
                      </span>
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className="staraigc-muted text-sm">今日暂无 AI 资讯。</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
