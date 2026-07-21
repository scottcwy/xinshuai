import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('email verification resolver disables only explicit false and defaults true', async () => {
  const { isEmailVerificationEnabled } =
    await import('../../src/modules/config/service.ts');

  assert.equal(
    isEmailVerificationEnabled({ email_verification_enabled: 'true' }),
    true
  );
  assert.equal(
    isEmailVerificationEnabled({ email_verification_enabled: 'false' }),
    false
  );
  assert.equal(isEmailVerificationEnabled({}), true);
  assert.equal(
    isEmailVerificationEnabled({ email_verification_enabled: 'unexpected' }),
    true
  );
});

test('email verification config keeps database, env, and secure default order', async () => {
  const [config, service, settings] = await Promise.all([
    read('src/config/index.ts'),
    read('src/modules/config/service.ts'),
    read('src/modules/config/settings.ts'),
  ]);

  assert.match(
    config,
    /email_verification_enabled:\s*procEnv\.EMAIL_VERIFICATION_ENABLED\s*\?\?\s*''/
  );
  assert.match(settings, /name:\s*'email_verification_enabled'/);
  assert.match(settings, /defaultValue:\s*'true'/);
  assert.match(
    service,
    /export function isEmailVerificationEnabled\(configs: ConfigMap\): boolean/
  );
  assert.match(
    service,
    /email_verification_enabled\?\.trim\(\)\.toLowerCase\(\)/
  );
  assert.match(service, /!== 'false'/);
  assert.match(service, /return \{ \.\.\.envConfigs, \.\.\.dbConfigs \}/);
});

test('Better Auth uses the shared policy and auto-signs in only when verification is optional', async () => {
  const [auth, route] = await Promise.all([
    read('src/core/auth/index.ts'),
    read('src/routes/api/auth/$.ts'),
  ]);

  assert.match(auth, /isEmailVerificationEnabled/);
  assert.match(
    auth,
    /const emailVerificationEnabled\s*=\s*isEmailVerificationEnabled/
  );
  assert.match(auth, /requireEmailVerification:\s*emailVerificationEnabled/);
  assert.match(auth, /autoSignIn:\s*!emailVerificationEnabled/);
  assert.doesNotMatch(auth, /requireEmailVerification:\s*true/);
  assert.match(route, /getAuthConfigs/);
  assert.doesNotMatch(route, /getDbConfigs/);
});

test('active session and every RBAC guard share the optional verification policy', async () => {
  const session = await read('src/core/auth/session.ts');

  assert.match(session, /getAuthConfigs/);
  assert.match(session, /isEmailVerificationEnabled/);
  assert.match(
    session,
    /const requireEmailVerification\s*=\s*isEmailVerificationEnabled/
  );
  assert.match(session, /if \(requireEmailVerification\)/);
  assert.match(session, /eq\(user\.emailVerified, true\)/);
  assert.match(session, /requireActiveSessionUser/);
  assert.match(session, /requireManagementRole/);
  assert.match(session, /requirePermission/);
});

test('integration seed allows unverified staff only when the policy is disabled', async () => {
  const seed = await read('scripts/seed-integration.ts');

  assert.match(seed, /getAllConfigs/);
  assert.match(seed, /isEmailVerificationEnabled/);
  assert.match(
    seed,
    /const requireEmailVerification\s*=\s*isEmailVerificationEnabled/
  );
  assert.match(seed, /if \(requireEmailVerification\)/);
  assert.match(seed, /admin user must have a verified email/);
  assert.match(seed, /teacher user must have a verified email/);
  assert.match(seed, /learner user must have a verified email/);
  assert.match(seed, /unverified user must remain unverified/);
});

test('optional registration does not weaken real email state or email-change verification', async () => {
  const [auth, signUp, verifyEmail, emailChange, schema] = await Promise.all([
    read('src/core/auth/index.ts'),
    read('src/routes/(auth)/sign-up.tsx'),
    read('src/routes/(auth)/verify-email.tsx'),
    read('src/modules/user/email-change-service.ts'),
    read('src/config/db/schema.postgres.ts'),
  ]);

  assert.match(
    schema,
    /emailVerified:\s*boolean\('email_verified'\)\.default\(false\)/
  );
  assert.doesNotMatch(auth, /emailVerified:\s*true/);
  assert.match(signUp, /result\.data\?\.token/);
  assert.match(signUp, /verify-email/);
  assert.doesNotMatch(signUp, /if \(emailVerificationEnabled\)/);
  assert.match(verifyEmail, /sendVerificationEmail/);
  assert.match(
    emailChange,
    /set\(\{ email: newEmail, emailVerified: true \}\)/
  );
  assert.match(emailChange, /createEmailVerificationToken/);
  assert.match(emailChange, /consume|delete.*verification/);
});
