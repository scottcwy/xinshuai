/**
 * Shared helpers for the auth + assignment full-flow specs.
 */
import { expect, type Page } from '@playwright/test';

import { E2E_EMAILS, E2E_PASSWORD } from '../../scripts/playwright-fixture.mjs';

export { E2E_EMAILS, E2E_PASSWORD };

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Sign in through the real UI and wait for the destination page. */
export async function signIn(
  page: Page,
  email: string,
  password: string,
  destination: RegExp
): Promise<void> {
  await page.goto('/sign-in');
  // Wait for client hydration so the React onSubmit handler is attached;
  // clicking too early triggers the native GET form submit (credentials in
  // the URL) on slow viewports.
  await page.waitForLoadState('networkidle');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(destination, { timeout: 15_000 });
}

/** Fill a TipTap editor (contenteditable) used by admin/learner forms. */
export async function fillEditor(
  page: Page,
  text: string,
  options: { index?: number } = {}
): Promise<void> {
  const editor = page
    .locator('[contenteditable="true"]')
    .nth(options.index ?? 0);
  await editor.click();
  await editor.fill(text);
  await expect(editor).toContainText(text);
}
