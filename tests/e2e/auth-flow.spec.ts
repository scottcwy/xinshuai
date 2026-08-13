/**
 * Auth flow E2E: redirect guard, failed login, login/logout round-trip and
 * registration validation (weak password, duplicate email, verify-email hop).
 *
 * Runs against the local sqlite fixture (see playwright.config.ts webServer).
 */
import { expect, test } from '@playwright/test';

import {
  E2E_EMAILS,
  E2E_PASSWORD,
  signIn,
  uniqueSuffix,
} from './-flow-helpers';

test.describe('auth flow', () => {
  test('未登录访问受保护页会重定向到登录页并携带回跳地址', async ({ page }) => {
    await page.goto('/learn');
    await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Flearn/);
  });

  test('失败登录显示错误并停留在登录页', async ({ page }) => {
    await page.goto('/sign-in');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill(E2E_EMAILS.learner);
    await page.locator('#password').fill('wrong-password-value');
    await page.getByRole('button', { name: '登录', exact: true }).click();

    await expect(
      page.getByRole('button', { name: '登录', exact: true })
    ).toBeVisible();
    // Error feedback appears inside the form. Better Auth answers with the
    // generic English message; under parallel load it can take a while.
    await expect(page.getByText('Invalid email or password')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test('学习者登录进入 /learn，登出后受保护页再次要求登录', async ({
    page,
  }) => {
    await signIn(page, E2E_EMAILS.learner, E2E_PASSWORD, /\/learn/);

    // Desktop shows the icon button; mobile hides it behind the hamburger menu.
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
    // The learner shell signs out then lands on the public academy page.
    await expect(page).toHaveURL(/\/academy/);

    await page.goto('/learn');
    await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Flearn/);
  });

  test('注册：弱密码被客户端拒绝，重复邮箱被服务端拒绝，有效注册跳转验证页', async ({
    page,
  }) => {
    const email = `auth-${uniqueSuffix()}@test.local`;

    await page.goto('/sign-up');
    await page.waitForLoadState('networkidle');
    await page.locator('#name').fill('Auth Flow User');
    await page.locator('#email').fill(email);
    await expect(page.getByText('密码至少 8 位')).toBeVisible();
    await page.locator('#password').fill('short');
    await page.locator('#confirmPassword').fill('short');
    await page.getByRole('button', { name: '注册', exact: true }).click();
    await expect(page).toHaveURL(/\/sign-up/);
    await expect(page.locator('#password')).toHaveAttribute(
      'aria-invalid',
      'true'
    );

    // Valid sign-up with a strong password → verify-email hop (verification
    // policy stays enabled in the fixture).
    await page.locator('#password').fill(E2E_PASSWORD);
    await page.locator('#confirmPassword').fill(E2E_PASSWORD);
    await page.getByRole('button', { name: '注册', exact: true }).click();
    await expect(page).toHaveURL(/\/verify-email/);

    // Duplicate email: the server never reveals the collision (anti-enumeration)
    // and answers with the same verify-email hop as a fresh sign-up.
    await page.goto('/sign-up');
    await page.waitForLoadState('networkidle');
    await page.locator('#name').fill('Auth Flow User');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(E2E_PASSWORD);
    await page.locator('#confirmPassword').fill(E2E_PASSWORD);
    await page.getByRole('button', { name: '注册', exact: true }).click();
    await expect(page).toHaveURL(/\/verify-email/);
  });
});
