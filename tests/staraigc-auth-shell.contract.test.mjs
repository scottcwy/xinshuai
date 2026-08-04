import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const AUTH_PAGES = [
  'src/routes/(auth)/sign-in.tsx',
  'src/routes/(auth)/sign-up.tsx',
  'src/routes/(auth)/forgot-password.tsx',
  'src/routes/(auth)/reset-password.tsx',
];

test('auth pages share the cosmic glass shell', async () => {
  for (const page of AUTH_PAGES) {
    const source = await read(page);
    assert.match(source, /AuthShell/, `${page} must render inside AuthShell`);
    assert.match(source, /AuthCard/, `${page} must render inside AuthCard`);
    assert.match(source, /AuthBrand/, `${page} must render the brand block`);
    assert.match(source, /AuthBadge/, `${page} must render the status badge`);
    assert.doesNotMatch(
      source,
      /bg-muted flex min-h-svh/,
      `${page} must drop the legacy muted-card layout`
    );
  }
});

test('auth shell encodes the MeeAI reference atmosphere', async () => {
  const [shell, styles] = await Promise.all([
    read('src/components/staraigc/auth-shell.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(shell, /mee-auth-stars/);
  assert.match(shell, /mee-auth-orb--amber/);
  assert.match(shell, /mee-auth-orb--indigo/);
  // Tilt must stay render-free and respect motion + touch preferences.
  assert.match(shell, /card\.style\.transform/);
  assert.match(shell, /prefers-reduced-motion: reduce/);
  assert.match(shell, /hover: hover/);

  assert.match(
    styles,
    /\.mee-auth-shell\s*\{[\s\S]*?background-color:\s*#09060e/s
  );
  assert.match(
    styles,
    /\.mee-auth-card\s*\{[\s\S]*?backdrop-filter:\s*blur\(35px\)/s
  );
  assert.match(
    styles,
    /\.mee-auth-orb--amber\s*\{[\s\S]*?background:\s*#f59e0b/s
  );
  assert.match(
    styles,
    /\.mee-auth-orb--indigo\s*\{[\s\S]*?background:\s*#6366f1/s
  );
  assert.match(styles, /@keyframes mee-auth-pulse/);
  assert.match(styles, /@keyframes mee-auth-orb-breathe/);
  assert.match(
    styles,
    /\.mee-auth-submit:hover:not\(:disabled\) \.mee-auth-submit__icon\s*\{[\s\S]*?translateX\(5px\)/s
  );
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.mee-auth-orb/s
  );
});

test('sign-in keeps its routing and session business logic intact', async () => {
  const page = await read('src/routes/(auth)/sign-in.tsx');

  assert.match(page, /safeCallbackUrl/);
  assert.match(page, /auth-callback\?redirect=/);
  assert.match(page, /resolveRoleHomeUrl/);
  assert.match(page, /window\.location\.assign/);
  assert.match(page, /EMAIL_NOT_VERIFIED/);
  assert.match(page, /sendVerificationEmail/);
});

test('sign-in ships remember-me without social login chrome', async () => {
  const page = await read('src/routes/(auth)/sign-in.tsx');

  assert.match(page, /rememberMe/);
  assert.match(
    page,
    /signIn\.email\(\{\s*email: value\.email,\s*password: value\.password,\s*rememberMe,\s*\}\)/
  );
  assert.match(page, /common\.sign\.remember_me/);
  assert.match(page, /common\.sign\.forgot_password/);
  assert.doesNotMatch(page, /google_sign_in|github_sign_in/);
  assert.doesNotMatch(page, /signIn\.social/);
});

test('sign-up keeps invite-code pre-validation intact', async () => {
  const page = await read('src/routes/(auth)/sign-up.tsx');

  assert.match(page, /\/api\/invite-codes\/validate/);
  assert.match(page, /\/api\/invite-codes\/redeem/);
  assert.match(page, /sendVerificationEmail/);
  assert.doesNotMatch(page, /google_sign_in|github_sign_in/);
});

test('remember-me copy exists in both locales', async () => {
  const [zh, en] = await Promise.all([
    read('messages/zh.json'),
    read('messages/en.json'),
  ]);

  assert.match(zh, /"common\.sign\.remember_me":\s*"记住登录状态"/);
  assert.match(en, /"common\.sign\.remember_me":\s*"Remember me"/);
});
