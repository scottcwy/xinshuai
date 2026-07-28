/**
 * Initialize the code-owned permission registry and built-in management roles.
 *
 * Usage:
 *   pnpm rbac:init
 *   pnpm rbac:init --admin-email=admin@example.com
 *   pnpm rbac:init --admin-email=admin@example.com --admin-password=your-password
 */

import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';

import * as schema from '../src/config/db/schema';
import { REGISTERED_PERMISSIONS } from '../src/core/auth/permissions';

async function createScriptDb() {
  const provider = process.env.DATABASE_PROVIDER || 'postgres';
  const url =
    process.env.DATABASE_URL ||
    (['sqlite', 'turso', 'd1'].includes(provider) ? 'file:data/local.db' : '');
  if (!url) throw new Error('DATABASE_URL is required');

  if (provider === 'postgres' || provider === 'postgresql') {
    const { drizzle } = await import('drizzle-orm/postgres-js');
    const postgres = (await import('postgres')).default;
    const client = postgres(url, { prepare: false, max: 1, idle_timeout: 10 });
    return { db: drizzle({ client }) as any, close: () => client.end() };
  }

  if (provider === 'mysql') {
    const { drizzle } = await import('drizzle-orm/mysql2');
    const mysql = await import('mysql2/promise');
    const connection = await mysql.createConnection(url);
    return {
      db: drizzle({ client: connection }) as any,
      close: () => connection.end(),
    };
  }

  const { createClient } = await import('@libsql/client');
  const { drizzle } = await import('drizzle-orm/libsql');
  const client = createClient({ url });
  return { db: drizzle({ client }) as any, close: () => {} };
}

const defaultPermissions = REGISTERED_PERMISSIONS.map(
  ({ code, resource, action, title, description }) => ({
    code,
    resource,
    action,
    title,
    description,
  })
);

const teacherPermissionCodes = [
  'admin.access',
  'courses.read',
  'courses.write',
  'assignments.read',
  'assignments.write',
  'submissions.read',
  'submissions.review',
  'progress.read',
  'media.read',
  'media.write',
];

const defaultRoles = [
  {
    name: 'admin',
    title: '管理员',
    description: '系统管理员，可执行全部已注册管理操作',
    isSystem: true,
    status: 'active',
    sort: 1,
    permissions: REGISTERED_PERMISSIONS.map((permission) => permission.code),
  },
  {
    name: 'teacher',
    title: '教师',
    description: '只能管理已绑定课程的教学内容和学习记录',
    isSystem: true,
    status: 'active',
    sort: 2,
    permissions: teacherPermissionCodes,
  },
];

async function initializeRBAC() {
  console.log('Starting RBAC initialization...\n');

  const provider = process.env.DATABASE_PROVIDER || 'postgres';
  console.log(`Database provider: ${provider}\n`);

  const { db, close } = await createScriptDb();

  try {
    await db.transaction(async (tx: any) => {
      console.log('Creating code-registered permissions...');
      const createdPermissions: Record<string, string> = {};

      for (const permission of defaultPermissions) {
        const [existing] = await tx
          .select()
          .from(schema.permission)
          .where(eq(schema.permission.code, permission.code))
          .limit(1);

        if (existing) {
          createdPermissions[permission.code] = existing.id;
          await tx
            .update(schema.permission)
            .set({
              resource: permission.resource,
              action: permission.action,
              title: permission.title,
              description: permission.description,
            })
            .where(eq(schema.permission.id, existing.id));
          console.log(`  [sync] ${permission.code}`);
        } else {
          const id = uuidv4();
          await tx.insert(schema.permission).values({ id, ...permission });
          createdPermissions[permission.code] = id;
          console.log(`  [new]  ${permission.code}`);
        }
      }

      console.log(`\nPermissions: ${Object.keys(createdPermissions).length}\n`);
      console.log('Creating built-in management roles...');
      const createdRoles: Record<string, string> = {};

      for (const roleData of defaultRoles) {
        const [existingRole] = await tx
          .select()
          .from(schema.role)
          .where(eq(schema.role.name, roleData.name))
          .limit(1);

        let roleId: string;
        if (existingRole) {
          roleId = existingRole.id;
          await tx
            .update(schema.role)
            .set({
              title: roleData.title,
              description: roleData.description,
              status: roleData.status,
              isSystem: roleData.isSystem,
              sort: roleData.sort,
            })
            .where(eq(schema.role.id, roleId));
          console.log(`  [sync] ${roleData.name}`);
        } else {
          roleId = uuidv4();
          await tx.insert(schema.role).values({
            id: roleId,
            name: roleData.name,
            title: roleData.title,
            description: roleData.description,
            status: roleData.status,
            isSystem: roleData.isSystem,
            sort: roleData.sort,
          });
          console.log(`  [new]  ${roleData.name}`);
        }
        createdRoles[roleData.name] = roleId;

        await tx
          .delete(schema.rolePermission)
          .where(eq(schema.rolePermission.roleId, roleId));

        for (const code of roleData.permissions) {
          const permissionId = createdPermissions[code];
          if (!permissionId) {
            throw new Error(
              `Built-in role ${roleData.name} references unknown permission ${code}`
            );
          }
          await tx.insert(schema.rolePermission).values({
            id: uuidv4(),
            roleId,
            permissionId,
          });
        }
        console.log(
          `         -> assigned ${roleData.permissions.length} permissions`
        );
      }

      console.log(`\nRoles: ${Object.keys(createdRoles).length}\n`);

      const args = process.argv.slice(2);
      const adminEmailArg = args.find((arg) =>
        arg.startsWith('--admin-email=')
      );
      const adminPasswordArg = args.find((arg) =>
        arg.startsWith('--admin-password=')
      );

      if (!adminEmailArg) {
        console.log('To create an admin user, run:');
        console.log(
          '  pnpm rbac:init --admin-email=admin@example.com --admin-password=your-password'
        );
        return;
      }

      const adminEmail = adminEmailArg.slice('--admin-email='.length);
      const adminPassword = adminPasswordArg?.slice('--admin-password='.length);
      let [adminUser] = await tx
        .select()
        .from(schema.user)
        .where(eq(schema.user.email, adminEmail))
        .limit(1);

      if (!adminUser && adminPassword) {
        console.log(`Creating admin user: ${adminEmail}...`);
        const userId = uuidv4();
        await tx.insert(schema.user).values({
          id: userId,
          name: 'Admin',
          email: adminEmail,
          emailVerified: true,
          isActive: true,
        });
        await tx.insert(schema.account).values({
          id: uuidv4(),
          accountId: userId,
          providerId: 'credential',
          userId,
          password: await hashPassword(adminPassword),
        });
        [adminUser] = await tx
          .select()
          .from(schema.user)
          .where(eq(schema.user.id, userId))
          .limit(1);
        console.log(`  Created: ${adminEmail}`);
      } else if (!adminUser) {
        console.log(`  User not found: ${adminEmail}`);
        console.log(
          '  Add --admin-password=xxx to create the user automatically.'
        );
      }

      if (!adminUser) return;

      const adminRoleId = createdRoles.admin;
      const [existingAssignment] = await tx
        .select()
        .from(schema.userRole)
        .where(
          and(
            eq(schema.userRole.userId, adminUser.id),
            eq(schema.userRole.roleId, adminRoleId)
          )
        )
        .limit(1);

      if (!existingAssignment) {
        await tx.insert(schema.userRole).values({
          id: uuidv4(),
          userId: adminUser.id,
          roleId: adminRoleId,
        });
        console.log(`  Done: ${adminEmail} is now admin`);
      } else {
        console.log(`  Already admin: ${adminEmail}`);
      }
    });

    console.log('\nRBAC initialization complete.');
  } finally {
    await close();
  }
}

initializeRBAC()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
