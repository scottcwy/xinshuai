import { expect, test } from '@playwright/test';

import { E2E_EMAILS, E2E_PASSWORD, signIn } from './-flow-helpers';

test.describe('route navigation contract', () => {
  test('keeps the public root stable', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/$/);
    await expect(page).toHaveTitle(/浮光AIGC/);
  });

  test('renders an academy detail state instead of the catalog on a detail URL', async ({
    page,
  }) => {
    await page.goto('/academy/missing-route-course');

    await expect(page).toHaveURL(/\/academy\/missing-route-course$/);
    await expect(page.getByText('返回课程目录')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: '课程不可用' })
    ).toBeVisible();
    await expect(page.locator('.staraigc-course-list')).toHaveCount(0);
  });

  test('canonicalizes the settings compatibility entry before auth redirect', async ({
    page,
  }) => {
    await page.goto('/settings');

    await expect(page).toHaveURL(
      /\/sign-in\?callbackUrl=%2Fsettings%2Fprofile/
    );
  });

  test('shows a dedicated authorization failure page', async ({ page }) => {
    await page.goto('/forbidden');

    await expect(page).toHaveURL(/\/forbidden$/);
    await expect(page.getByRole('heading', { name: '无权访问' })).toBeVisible();
    await expect(
      page.getByRole('link', { name: '返回学习中心' })
    ).toBeVisible();
  });

  test('opens the admin profile in the current tab and preserves back navigation', async ({
    page,
    context,
  }) => {
    await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin$/);

    if ((page.viewportSize()?.width ?? 0) < 768) {
      await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
    }

    const pageCountBefore = context.pages().length;
    await page
      .getByRole('button', { name: new RegExp(E2E_EMAILS.admin) })
      .click();
    await page.getByRole('menuitem', { name: '个人资料', exact: true }).click();

    await expect(page).toHaveURL(/\/settings\/profile$/);
    expect(context.pages()).toHaveLength(pageCountBefore);

    await page.goBack();
    await expect(page).toHaveURL(/\/admin$/);
  });
});
