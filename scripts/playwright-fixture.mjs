/**
 * Shared credentials for the Playwright sqlite fixture.
 *
 * The admin account + roles are created by `pnpm rbac:init` in the
 * playwright webServer command; teacher/learner are created by
 * `scripts/prepare-playwright-seed.mts`. Keep this file plain ESM so both the
 * seed script (tsx) and the Playwright specs can import it.
 */
export const E2E_EMAILS = {
  admin: 'e2e-admin@fixture.test',
  teacher: 'e2e-teacher@fixture.test',
  learner: 'e2e-learner@fixture.test',
};

export const E2E_PASSWORD = 'E2ePass!2026';
