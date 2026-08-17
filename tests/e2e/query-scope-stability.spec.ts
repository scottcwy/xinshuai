/**
 * 会话作用域下的查询缓存稳定性（docs/specs/session-query-scope-stability-v1.md）。
 *
 * 整页加载不得因 useSession pending -> resolved 翻转根 QueryClient 的 scope key：
 * - body 首节点引用不得被替换（无整树重挂载，挂载型动效不重播）；
 * - 每个动画元素不因重挂载而二次启动（同一元素 × 同一动画名若多次启动，
 *   必须是同一时刻的伪元素爆发，而非跨时间的重播）；
 * - 每个 public 查询接口不得出现第二波请求（get-session 解析后不重跑）。
 *
 * Runs against the local sqlite fixture (see playwright.config.ts webServer).
 */
import { expect, test, type Page } from '@playwright/test';

import { E2E_EMAILS, E2E_PASSWORD, signIn } from './-flow-helpers';

const PUBLIC_API_PREFIX = '/api/public/';
// 伪元素（::before/::after）动画与元素本体同毫秒启动；重挂载重播则跨时间。
const PSEUDO_BURST_MS = 100;

type AnimationEvent = { aid: number; name: string; t: number };

type Probe = {
  bodyReplacements: number;
  anims: AnimationEvent[];
};

/** Install a probe that tracks body first-node replacement + animationstart. */
function installProbe(page: Page): void {
  page.addInitScript(() => {
    const state: Probe & { firstEl: Element | null } = {
      bodyReplacements: 0,
      firstEl: null,
      anims: [],
    };
    (window as unknown as { __queryScopeProbe?: Probe }).__queryScopeProbe =
      state;

    let aid = 0;
    const observer = new MutationObserver(() => {
      const el = document.body?.firstElementChild;
      if (!el) return;
      if (state.firstEl === null) {
        state.firstEl = el;
        return;
      }
      if (el !== state.firstEl) {
        state.bodyReplacements += 1;
        state.firstEl = el;
      }
    });

    // 捕获基线放在首个 rAF：hydration 之后、任何 pending->resolved 重挂载
    // （若有）之前，避免把重挂载误判成首次捕获。
    const start = () => {
      if (document.body) {
        state.firstEl = document.body.firstElementChild;
        observer.observe(document.body, { childList: true });
      } else {
        requestAnimationFrame(start);
      }
    };
    requestAnimationFrame(start);

    document.addEventListener(
      'animationstart',
      (event) => {
        const target = event.target as Element & { __aid?: number };
        if (!target.__aid) target.__aid = ++aid;
        state.anims.push({
          aid: target.__aid,
          name: event.animationName,
          t: performance.now(),
        });
      },
      true
    );
  });
}

function readProbe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const probe = (window as unknown as { __queryScopeProbe?: Probe })
      .__queryScopeProbe;
    if (!probe) throw new Error('query scope probe was not installed');
    return { bodyReplacements: probe.bodyReplacements, anims: probe.anims };
  });
}

function trackPublicQueryResponses(page: Page): Map<string, number> {
  const counts = new Map<string, number>();
  page.on('response', (response) => {
    const url = response.url();
    if (!url.includes(PUBLIC_API_PREFIX) || !response.ok()) return;
    const path = new URL(url).pathname;
    counts.set(path, (counts.get(path) ?? 0) + 1);
  });
  return counts;
}

async function openPage(
  page: Page,
  route: string
): Promise<Map<string, number>> {
  const counts = trackPublicQueryResponses(page);
  await Promise.all([
    page.waitForResponse((response) =>
      response.url().includes('/api/auth/get-session')
    ),
    page.goto(route),
  ]);
  // 给 get-session 解析后的潜在重挂载/动画重播留出余量（修复后不应发生）。
  await page.waitForTimeout(2000);
  return counts;
}

function assertAnimationsOncePerElement(anims: AnimationEvent[]): void {
  const byElementAndName = new Map<
    string,
    { count: number; minT: number; maxT: number }
  >();
  for (const anim of anims) {
    const key = `${anim.aid}:${anim.name}`;
    const entry = byElementAndName.get(key) ?? {
      count: 0,
      minT: anim.t,
      maxT: anim.t,
    };
    entry.count += 1;
    entry.minT = Math.min(entry.minT, anim.t);
    entry.maxT = Math.max(entry.maxT, anim.t);
    byElementAndName.set(key, entry);
  }
  for (const [key, entry] of byElementAndName) {
    if (entry.count === 1) continue;
    expect(
      entry.maxT - entry.minT,
      `动画 ${key} 多次启动必须是同一时刻的伪元素爆发，不得是重挂载重播`
    ).toBeLessThanOrEqual(PSEUDO_BURST_MS);
  }
}

async function assertPageLoadStable(page: Page, counts: Map<string, number>) {
  const probe = await readProbe(page);
  expect(probe.bodyReplacements, 'body 首节点不得被替换（无整树重挂载）').toBe(
    0
  );
  assertAnimationsOncePerElement(probe.anims);

  for (const [path, count] of counts) {
    expect(count, `public 查询 ${path} 不得出现第二波请求`).toBe(1);
  }
  // runtime-config 在根 provider 里必发，是“早期查询必跑两轮”的稳定探针。
  expect(
    counts.get('/api/public/runtime-config') ?? 0,
    'runtime-config 恰好一次'
  ).toBe(1);
}

const ANONYMOUS_ROUTES = [
  '/',
  '/about',
  '/contact',
  '/portfolio',
  '/academy',
  '/sign-in',
];

test.describe('会话作用域查询缓存稳定性', () => {
  for (const route of ANONYMOUS_ROUTES) {
    test(`匿名整页加载 ${route}：无整树重挂载、动效一次、查询一轮`, async ({
      page,
    }) => {
      installProbe(page);
      const counts = await openPage(page, route);
      await assertPageLoadStable(page, counts);
    });
  }

  test('已登录整页加载 /learn：无整树重挂载、动效一次、查询一轮', async ({
    page,
  }) => {
    installProbe(page);
    // signIn 会触发真实的 anonymous -> user scope 翻转（预期行为），其查询
    // 计数必须从 reload 前快照中扣除，只断言新页面加载内的增量。
    const counts = trackPublicQueryResponses(page);
    await signIn(page, E2E_EMAILS.learner, E2E_PASSWORD, /\/learn/);
    // 登录触发的 anonymous -> user 重挂载会重发一次 runtime-config，等网络
    // 收敛后再快照，避免 in-flight 响应落入 reload 计数（CI 间歇假红）。
    // 注：登录走 window.location.assign 硬跳转（sign-in.tsx），探针随文档
    // 重置，无法观测旧文档内的重挂载；DECIDED 2（真实切换仍重建）由
    // tests/admin-boundary.test.ts 的 scope/key/三元逻辑锁兜底。
    await page.waitForLoadState('networkidle');

    const beforeReload = new Map(counts);

    // 重新整页加载，验证 SSR 阶段解析出 user scope 后首屏即稳定。
    await Promise.all([
      page.waitForResponse((response) =>
        response.url().includes('/api/auth/get-session')
      ),
      page.reload(),
    ]);
    await page.waitForTimeout(2000);

    const probe = await readProbe(page);
    expect(
      probe.bodyReplacements,
      'body 首节点不得被替换（无整树重挂载）'
    ).toBe(0);
    assertAnimationsOncePerElement(probe.anims);

    // reload 会重建查询缓存，整页重新请求是预期行为；出现第二次才是第二轮。
    for (const [path, count] of counts) {
      const delta = count - (beforeReload.get(path) ?? 0);
      expect(
        delta,
        `public 查询 ${path} 在 reload 后不得出现第二波请求`
      ).toBeLessThanOrEqual(1);
    }
  });

  test('登出后整页加载稳定：无整树重挂载、动效一次、查询一轮', async ({
    page,
  }) => {
    installProbe(page);
    const counts = trackPublicQueryResponses(page);
    await signIn(page, E2E_EMAILS.learner, E2E_PASSWORD, /\/learn/);

    // 登出走真实 UI 路径（与 auth-flow 一致）：user -> anonymous 翻转。
    const isMobile = (page.viewportSize()?.width ?? 1440) < 768;
    if (isMobile) {
      const openNav = page.getByRole('button', { name: '打开导航' });
      await expect(openNav).toBeVisible();
      await openNav.click();
      await page.getByRole('button', { name: '退出登录' }).click();
    } else {
      const logoutButton = page.locator(
        'nav[aria-label="学员导航"] button[aria-label="退出登录"]'
      );
      await expect(logoutButton).toBeVisible();
      await logoutButton.click();
    }
    await expect(page).toHaveURL(/\/academy/);
    await page.waitForLoadState('networkidle');

    const beforeReload = new Map(counts);
    await Promise.all([
      page.waitForResponse((response) =>
        response.url().includes('/api/auth/get-session')
      ),
      page.reload(),
    ]);
    await page.waitForTimeout(2000);

    const probe = await readProbe(page);
    expect(
      probe.bodyReplacements,
      'body 首节点不得被替换（无整树重挂载）'
    ).toBe(0);
    assertAnimationsOncePerElement(probe.anims);
    for (const [path, count] of counts) {
      const delta = count - (beforeReload.get(path) ?? 0);
      expect(
        delta,
        `public 查询 ${path} 在 reload 后不得出现第二波请求`
      ).toBeLessThanOrEqual(1);
    }
  });

  test('SPA 站内跳转 / -> /about：不重挂载、不重发已请求的 public 查询', async ({
    page,
  }) => {
    installProbe(page);
    const counts = await openPage(page, '/');
    const before = await readProbe(page);

    await page.evaluate(() => {
      const link = document.querySelector('a[href="/about"]');
      if (!(link instanceof HTMLAnchorElement)) {
        throw new Error('未找到 /about 导航链接');
      }
      link.click();
    });
    await page.waitForURL('**/about');
    await page.waitForTimeout(1500);

    const after = await readProbe(page);
    expect(
      after.bodyReplacements - before.bodyReplacements,
      'SPA 跳转不得触发整树重挂载'
    ).toBe(0);

    for (const [path, count] of counts) {
      expect(count, `SPA 跳转后 ${path} 不得重复请求`).toBe(1);
    }
  });
});
