/**
 * Playwright PostgreSQL seed: creates the teacher + learner accounts used by
 * the assignment full-flow spec. The admin account and admin/teacher roles are
 * created beforehand by `pnpm rbac:init --admin-email=... --admin-password=...`
 * (wired into the playwright.config.ts webServer command).
 *
 * Idempotent: users and role assignments are only created when missing.
 * Run via `tsx scripts/prepare-playwright-seed.mts` after `pnpm db:push`.
 */
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { v4 as uuidv4 } from 'uuid';

import * as schema from '../src/config/db/schema';
import { E2E_EMAILS, E2E_PASSWORD } from './playwright-fixture.mjs';

async function main() {
  const url = process.env.DATABASE_URL || '';
  if (!url) {
    throw new Error(
      'DATABASE_URL is required for the Playwright PostgreSQL seed'
    );
  }
  const client = postgres(url);
  const database = drizzle({ client });

  const roles = await database
    .select({ id: schema.role.id, name: schema.role.name })
    .from(schema.role);
  const teacherRoleId = roles.find((role) => role.name === 'teacher')?.id;
  if (!teacherRoleId) {
    throw new Error(
      'teacher role not found; run `pnpm rbac:init` before this seed'
    );
  }

  const passwordHash = await hashPassword(E2E_PASSWORD);
  const now = new Date();

  for (const [label, email] of Object.entries(E2E_EMAILS)) {
    if (label === 'admin') continue; // created by rbac:init
    const [existing] = await database
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1);
    if (existing) {
      console.log(`  ok ${label}: ${email} (exists)`);
      continue;
    }
    const userId = uuidv4();
    await database.insert(schema.user).values({
      id: userId,
      name: label === 'teacher' ? 'E2E Teacher' : 'E2E Learner',
      email,
      emailVerified: true,
      isActive: true,
      image: null,
      utmSource: '',
      ip: '',
      locale: '',
      createdAt: now,
      updatedAt: now,
    });
    await database.insert(schema.account).values({
      id: uuidv4(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
      createdAt: now,
      updatedAt: now,
    });
    if (label === 'teacher') {
      await database.insert(schema.userRole).values({
        id: uuidv4(),
        userId,
        roleId: teacherRoleId,
        createdAt: now,
        updatedAt: now,
        expiresAt: null,
      });
    }
    console.log(`  + ${label}: ${email}`);
  }
  console.log('Playwright auth seed ready.');
  await client.end();
}

main().catch((error) => {
  console.error('Playwright auth seed failed:', error);
  process.exit(1);
});
