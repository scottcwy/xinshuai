import { expect, test } from '@playwright/test';

const PUBLIC_ROUTES = [
  '/',
  '/about',
  '/contact',
  '/academy',
  '/team',
  '/team/5',
  '/portfolio',
  '/portfolio/1',
  '/pricing',
] as const;

type LayoutShiftWindow = Window & { __layoutShiftScore?: number };
type LayoutShiftEntry = PerformanceEntry & {
  value: number;
  hadRecentInput: boolean;
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as LayoutShiftWindow;
    target.__layoutShiftScore = 0;

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as LayoutShiftEntry[]) {
        if (!entry.hadRecentInput) {
          target.__layoutShiftScore =
            (target.__layoutShiftScore || 0) + entry.value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
});

for (const route of PUBLIC_ROUTES) {
  test(`${route} reserves media space and stays within the viewport`, async ({
    page,
  }) => {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.ok(), `${route} should return a successful response`).toBe(
      true
    );

    await page.evaluate(async () => {
      const pageHeight = document.documentElement.scrollHeight;
      for (let top = 0; top < pageHeight; top += window.innerHeight) {
        window.scrollTo(0, top);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve())
        );
      }
      window.scrollTo(0, 0);
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images, (image) =>
          image.decode().catch(() => undefined)
        )
      );
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
    });

    const pageMetrics = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      layoutShiftScore: (window as LayoutShiftWindow).__layoutShiftScore || 0,
    }));
    expect(
      pageMetrics.scrollWidth,
      `${route} must not create horizontal overflow`
    ).toBeLessThanOrEqual(pageMetrics.clientWidth + 1);
    expect(
      pageMetrics.layoutShiftScore,
      `${route} must keep CLS within the 0.1 Core Web Vitals budget`
    ).toBeLessThanOrEqual(0.1);

    const imageProblems = await page.locator('img').evaluateAll((images) =>
      images.flatMap((element) => {
        const image = element as HTMLImageElement;
        const source =
          image.currentSrc || image.getAttribute('src') || '<unknown>';
        const width = Number(image.getAttribute('width'));
        const height = Number(image.getAttribute('height'));
        const problems: string[] = [];
        if (!image.complete || image.naturalWidth === 0) {
          problems.push(`${source}: failed to load`);
        }
        if (!(width > 0 && height > 0)) {
          problems.push(
            `${source}: missing positive width and height attributes`
          );
        }
        return problems;
      })
    );
    expect(imageProblems, imageProblems.join('\n')).toEqual([]);
  });
}
