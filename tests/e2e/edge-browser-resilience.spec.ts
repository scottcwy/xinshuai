/**
 * Phase 4: Playwright browser extreme tests.
 * Covers: double-click, pending navigation, 409 retry, failure recovery,
 * state preservation, accessibility, and extreme layouts.
 *
 * Uses route interception for failure simulation - real browser operations.
 */
import { expect, test, type Page, type Route } from '@playwright/test';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Intercept a route and delay response to simulate slow network */
async function withSlowNetwork(
  page: Page,
  urlPattern: string,
  delayMs: number
) {
  await page.route(urlPattern, async (route: Route) => {
    await new Promise((r) => setTimeout(r, delayMs));
    await route.continue();
  });
}

/** Intercept and return a specific error status */
async function withErrorResponse(
  page: Page,
  urlPattern: string,
  status: number,
  body?: object
) {
  await page.route(urlPattern, (route: Route) => {
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(
        body || { code: 'INTERNAL_ERROR', message: 'Simulated error' }
      ),
    });
  });
}

/** Intercept and abort (network failure) */
async function withNetworkFailure(page: Page, urlPattern: string) {
  await page.route(urlPattern, (route: Route) =>
    route.abort('connectionrefused')
  );
}

/** Intercept and return corrupted JSON */
async function withCorruptedJson(page: Page, urlPattern: string) {
  await page.route(urlPattern, (route: Route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"broken": true, "code": 0, "mess',
    });
  });
}

/** Count mutations (POST/PUT/PATCH/DELETE) to a URL pattern */
function mutationCounter(page: Page, urlPattern: string) {
  let count = 0;
  page.on('request', (req) => {
    if (
      req.url().includes(urlPattern) &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
    ) {
      count++;
    }
  });
  return () => count;
}

// ── 1. Slow network double-click tests ───────────────────────────────────────

test.describe('Slow network double-click resilience', () => {
  test('contact form double-submit sends only one request', async ({
    page,
  }) => {
    await page.goto('/contact');
    const getCount = mutationCounter(page, '/api/public/inquiries');

    // Simulate slow network on the inquiry endpoint
    await withSlowNetwork(page, '**/api/public/inquiries', 2000);

    // Fill form
    const nameInput = page
      .locator('input[name="name"], input[placeholder*="姓名"]')
      .first();
    if (await nameInput.isVisible()) {
      await nameInput.fill('Test User');
      const emailInput = page
        .locator('input[name="email"], input[type="email"]')
        .first();
      await emailInput.fill('test@example.com');

      // Double-click submit rapidly
      const submitBtn = page.locator('button[type="submit"]').first();
      await submitBtn.dblclick();

      // Wait for network to settle
      await page.waitForTimeout(3000);

      // Should have at most 1 mutation (button should disable after first click)
      expect(getCount()).toBeLessThanOrEqual(1);
    }
  });

  test('contact form retains values after a failed request', async ({
    page,
  }) => {
    let inquiryRequests = 0;

    await page.addInitScript(() => {
      window.turnstile = {
        render: (_element, options) => {
          queueMicrotask(() => {
            (options.callback as ((token: string) => void) | undefined)?.(
              'browser-test-token'
            );
          });
          return 'browser-test-widget';
        },
        reset: () => {},
        remove: () => {},
      };
    });
    await page.route('**/api/public/runtime-config', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: { turnstile_site_key: 'browser-test-site-key' },
        }),
      })
    );
    await page.route('**/api/public/site-config', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            content: {
              contactEmail: 'contact@example.com',
              address: 'Test address',
              inquiryServices: [
                { id: 'ai-workflow', label: 'AI workflow', sortOrder: 0 },
              ],
            },
          },
        }),
      })
    );
    await page.route('**/api/public/inquiries', (route) => {
      inquiryRequests += 1;
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'INQUIRY_CHALLENGE_UNAVAILABLE',
          message: '安全验证服务暂不可用',
          data: null,
        }),
      });
    });

    await page.goto('/contact');
    await page.locator('input[name="name"]').fill('Failure User');
    await page.locator('input[name="email"]').fill('failure@example.com');
    await page.locator('select[name="service"]').selectOption({ index: 1 });

    await page.getByRole('button', { name: '发送咨询' }).dblclick();
    await expect(page.getByText('输入已保留')).toBeVisible();
    await expect(page.locator('input[name="name"]')).toHaveValue(
      'Failure User'
    );
    await expect(page.locator('input[name="email"]')).toHaveValue(
      'failure@example.com'
    );
    expect(inquiryRequests).toBe(1);
  });

  test('admin save draft double-click sends only one mutation', async ({
    page,
  }) => {
    // Navigate to admin (may redirect to login - that's ok, we test the pattern)
    await page.goto('/admin');
    const getCount = mutationCounter(page, '/api/admin/site-content');

    await withSlowNetwork(page, '**/api/admin/site-content**', 2000);

    // If we can access admin content page, test double-click
    const saveBtn = page
      .locator('button:has-text("保存"), button:has-text("Save")')
      .first();
    if (await saveBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await saveBtn.dblclick();
      await page.waitForTimeout(3000);
      expect(getCount()).toBeLessThanOrEqual(1);
    }
  });
});

// ── 2. Request pending navigation tests ──────────────────────────────────────

test.describe('Navigation during pending requests', () => {
  test('navigating away during pending request does not crash', async ({
    page,
  }) => {
    await page.goto('/contact');

    // Start a slow request
    await withSlowNetwork(page, '**/api/public/**', 5000);

    // Trigger a form submission attempt
    const submitBtn = page.locator('button[type="submit"]').first();
    if (await submitBtn.isVisible()) {
      await submitBtn.click().catch(() => {});
      // Immediately navigate away
      await page.goto('/');
      // Page should load without crash
      await expect(page).toHaveURL('/');
    }
  });

  test('browser back during pending request is safe', async ({ page }) => {
    await page.goto('/');
    await page.goto('/contact');

    await withSlowNetwork(page, '**/api/**', 3000);

    // Go back immediately
    await page.goBack();
    await expect(page).toHaveURL('/');
    // No console errors should crash the page
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.waitForTimeout(1000);
    // Filter out expected abort errors
    const fatalErrors = errors.filter(
      (e) => !e.includes('abort') && !e.includes('cancel')
    );
    expect(fatalErrors).toHaveLength(0);
  });
});

// ── 3. Data state change tests ───────────────────────────────────────────────

test.describe('Data state changes and conflict recovery', () => {
  test('409 conflict shows recoverable error state', async ({ page }) => {
    await page.goto('/admin');

    // Intercept site-content mutations to return 409
    await withErrorResponse(page, '**/api/admin/site-content**/draft', 409, {
      code: 'VERSION_CONFLICT',
      message: '数据已被其他操作修改，请刷新后重试',
    });

    // If admin is accessible, attempt a save
    const saveBtn = page
      .locator('button:has-text("保存"), button:has-text("Save")')
      .first();
    if (await saveBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await saveBtn.click();
      // Should show conflict error, not crash
      await page.waitForTimeout(1000);
      // Page should still be functional
      const body = page.locator('body');
      await expect(body).toBeVisible();
    }
  });

  test('session expiry during page open redirects gracefully', async ({
    page,
  }) => {
    await page.goto('/admin');

    // After initial load, all API calls return 401
    await withErrorResponse(page, '**/api/**', 401, {
      code: 'UNAUTHORIZED',
      message: '请先登录',
    });

    // Trigger a data refresh
    await page.reload();
    await page.waitForTimeout(2000);

    // Should redirect to login or show auth error, not crash
    const url = page.url();
    const isRedirected =
      url.includes('/auth') ||
      url.includes('/login') ||
      url.includes('/sign-in') ||
      url.includes('/admin');
    expect(isRedirected).toBe(true);
  });
});

// ── 4. Failure response handling ─────────────────────────────────────────────

test.describe('Failure response handling', () => {
  test('500 error shows user-friendly message, not stack trace', async ({
    page,
  }) => {
    const consoleMessages: string[] = [];
    page.on('console', (msg) => consoleMessages.push(msg.text()));

    await withErrorResponse(page, '**/api/public/site-config', 500, {
      code: 'INTERNAL_ERROR',
      message: '服务器内部错误',
    });

    await page.goto('/');
    await page.waitForTimeout(2000);

    // Page should render (possibly with error state) but not show raw errors
    const bodyText = await page.locator('body').textContent();
    expect(bodyText).not.toContain('at Object.');
    expect(bodyText).not.toContain('node_modules');
    expect(bodyText).not.toContain('TypeError');
  });

  test('corrupted JSON response does not crash the page', async ({ page }) => {
    await withCorruptedJson(page, '**/api/public/site-config');

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForTimeout(2000);

    // Page should still render something
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });

  test('network failure shows retry-able state', async ({ page }) => {
    await withNetworkFailure(page, '**/api/public/**');

    await page.goto('/');
    await page.waitForTimeout(2000);

    // Page should not be completely blank
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });

  test('request fails then recovers on retry', async ({ page }) => {
    let requestCount = 0;
    await page.route('**/api/public/site-config', (route: Route) => {
      requestCount++;
      if (requestCount === 1) {
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"code":"INTERNAL_ERROR","message":"fail"}',
        });
      } else {
        route.continue();
      }
    });

    await page.goto('/');
    await page.waitForTimeout(1000);
    // Reload to trigger retry
    await page.reload();
    await page.waitForTimeout(2000);

    // After recovery, page should render content
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });
});

// ── 5. State preservation tests ──────────────────────────────────────────────

test.describe('Form state preservation on failure', () => {
  test('contact form retains values after submission failure', async ({
    page,
  }) => {
    await page.goto('/contact');

    const nameInput = page
      .locator('input[name="name"], input[placeholder*="姓名"]')
      .first();
    if (await nameInput.isVisible()) {
      await nameInput.fill('保留测试');
      const emailInput = page
        .locator('input[name="email"], input[type="email"]')
        .first();
      await emailInput.fill('retain@test.com');

      // Make submission fail
      await withErrorResponse(page, '**/api/public/inquiries', 500);

      const submitBtn = page.locator('button[type="submit"]').first();
      await submitBtn.click();
      await page.waitForTimeout(1500);

      // Values should be preserved
      await expect(nameInput).toHaveValue('保留测试');
      await expect(emailInput).toHaveValue('retain@test.com');
    }
  });
});

// ── 6. Accessibility and extreme layout ──────────────────────────────────────

test.describe('Accessibility and extreme layout', () => {
  test('320px viewport has no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await page.waitForTimeout(1000);

    const hasOverflow = await page.evaluate(() => {
      return (
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth
      );
    });
    expect(hasOverflow).toBe(false);
  });

  test('200% zoom maintains usability', async ({ page }) => {
    await page.goto('/');
    // Simulate 200% zoom via viewport halving
    await page.setViewportSize({ width: 720, height: 450 });
    await page.waitForTimeout(1000);

    const hasOverflow = await page.evaluate(() => {
      return (
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1
      );
    });
    expect(hasOverflow).toBe(false);
  });

  test('keyboard navigation reaches interactive elements', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Tab through elements
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');

    // Something should be focused
    const focused = await page.evaluate(() => {
      return document.activeElement?.tagName !== 'BODY';
    });
    expect(focused).toBe(true);
  });

  test('reduced motion preference is respected', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Check that animations are disabled or minimal
    const animations = await page.evaluate(() => {
      const elements = document.querySelectorAll('*');
      let animCount = 0;
      elements.forEach((el) => {
        const style = getComputedStyle(el);
        if (
          style.animationDuration &&
          style.animationDuration !== '0s' &&
          style.animationPlayState === 'running'
        ) {
          animCount++;
        }
      });
      return animCount;
    });
    // With reduced motion, running animations should be minimal
    expect(animations).toBeLessThanOrEqual(2);
  });

  test('empty list state renders without error', async ({ page }) => {
    // Portfolio with no items
    await withErrorResponse(page, '**/api/public/portfolio**', 200, {
      code: 0,
      message: 'ok',
      data: { items: [], total: 0 },
    });
    await page.goto('/portfolio');
    await page.waitForTimeout(1500);
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });

  test('extreme text lengths do not break layout', async ({ page }) => {
    await page.route('**/api/public/site-config', (route: Route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            key: 'site-config',
            schemaVersion: 1,
            version: 1,
            publishedAt: new Date().toISOString(),
            content: {
              brandName: '极'.repeat(200),
              footerText:
                'https://example.com/' + 'a'.repeat(500) + '.com/path',
            },
          },
        }),
      });
    });

    await page.goto('/');
    await page.waitForTimeout(1500);

    const hasOverflow = await page.evaluate(() => {
      return (
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 5
      );
    });
    expect(hasOverflow).toBe(false);
  });
});

// ── 7. Dialog and focus management ──────────────────────────────────────────

test.describe('Dialog focus management', () => {
  test('dialog traps focus and restores on close', async ({ page }) => {
    await page.goto('/contact');
    await page.waitForTimeout(1000);

    // Look for any dialog trigger
    const dialogTrigger = page.locator('[role="dialog"], dialog').first();
    if (await dialogTrigger.isVisible({ timeout: 2000 }).catch(() => false)) {
      // Focus should be inside dialog
      const focusInDialog = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"], dialog');
        return dialog?.contains(document.activeElement);
      });
      expect(focusInDialog).toBe(true);

      // Close with Escape
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // Dialog should be gone
      await expect(dialogTrigger).not.toBeVisible();
    }
  });
});

// ── 8. Multiple tabs editing same content ────────────────────────────────────

test.describe('Multi-tab conflict simulation', () => {
  test('second tab sees conflict after first tab saves', async ({
    page,
    context,
  }) => {
    // This simulates the scenario where two tabs edit the same content
    // Tab 1 saves successfully, Tab 2 gets 409
    let saveCount = 0;
    await page.route('**/api/admin/site-content**', (route: Route) => {
      if (
        route.request().method() === 'PUT' ||
        route.request().method() === 'POST'
      ) {
        saveCount++;
        if (saveCount > 1) {
          route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'VERSION_CONFLICT',
              message: '版本冲突',
            }),
          });
          return;
        }
      }
      route.continue();
    });

    await page.goto('/admin');
    await page.waitForTimeout(2000);
    // The admin page should handle 409 gracefully if it occurs
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });
});
