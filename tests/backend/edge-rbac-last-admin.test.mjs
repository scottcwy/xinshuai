/**
 * Phase 2: RBAC, last-admin protection, and stale session invalidation.
 *
 * Covers concurrent admin role removal, last-admin invariant under expiry,
 * session revocation on permission change, self-modification guards,
 * atomic rollback, and fail-closed behaviour for custom roles.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  api,
  assertEnvelope,
  assertErrorEnvelope,
  assertStatus,
  assertSuccessEnvelope,
  Barrier,
  BASE_URL,
  concurrentAll,
  getDb,
  getSchema,
  runId,
  signIn,
} from './edge-shared.mjs';

const ADMIN_EMAIL =
  process.env.EDGE_TEST_ADMIN_EMAIL ||
  process.env.INTEGRATION_ADMIN_EMAIL ||
  '';
const ADMIN_PASSWORD =
  process.env.EDGE_TEST_ADMIN_PASSWORD ||
  process.env.INTEGRATION_ADMIN_PASSWORD ||
  '';
const ADMIN2_EMAIL = process.env.EDGE_TEST_ADMIN2_EMAIL || '';
const ADMIN2_PASSWORD = process.env.EDGE_TEST_ADMIN2_PASSWORD || '';
const LEARNER_EMAIL = process.env.EDGE_TEST_LEARNER_EMAIL || '';
const LEARNER_PASSWORD = process.env.EDGE_TEST_LEARNER_PASSWORD || '';

const hasCreds = ADMIN_EMAIL && ADMIN_PASSWORD;
const hasTwoAdmins = hasCreds && ADMIN2_EMAIL && ADMIN2_PASSWORD;

test('Phase 2: RBAC and last-admin edge cases', async (t) => {
  if (!BASE_URL || !hasCreds) {
    t.skip('Requires EDGE_TEST_BASE_URL + admin credentials');
    return;
  }

  let adminCookie = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const database = await getDb();
  const schema = await getSchema();
  const { eq, and } = await import('drizzle-orm');

  async function activeAdminCount() {
    const rows = await database
      .select({
        expiresAt: schema.userRole.expiresAt,
        isActive: schema.user.isActive,
        emailVerified: schema.user.emailVerified,
      })
      .from(schema.userRole)
      .innerJoin(schema.role, eq(schema.userRole.roleId, schema.role.id))
      .innerJoin(schema.user, eq(schema.userRole.userId, schema.user.id))
      .where(
        and(
          eq(schema.role.name, 'admin'),
          eq(schema.role.isSystem, true),
          eq(schema.role.status, 'active')
        )
      );
    const now = Date.now();
    return rows.filter(
      (row) =>
        row.isActive &&
        row.emailVerified &&
        (!row.expiresAt || row.expiresAt.getTime() > now)
    ).length;
  }

  async function restoreFixtureAdmin(userId, roleId) {
    await database
      .update(schema.user)
      .set({ isActive: true })
      .where(eq(schema.user.id, userId));
    const [existing] = await database
      .select({ id: schema.userRole.id })
      .from(schema.userRole)
      .where(
        and(
          eq(schema.userRole.userId, userId),
          eq(schema.userRole.roleId, roleId)
        )
      )
      .limit(1);
    if (existing) {
      await database
        .update(schema.userRole)
        .set({ expiresAt: null })
        .where(eq(schema.userRole.id, existing.id));
    } else {
      await database.insert(schema.userRole).values({
        id: runId('restore-admin-' + userId),
        userId,
        roleId,
        assignedBy: userId,
        expiresAt: null,
      });
    }
  }

  // ── 1. Two admins concurrently remove each other's admin role ───────────
  await t.test(
    'concurrent mutual admin role removal preserves a global admin',
    async (t2) => {
      if (!hasTwoAdmins) {
        t2.skip('Requires two admin accounts');
        return;
      }

      const admin2Cookie = await signIn(ADMIN2_EMAIL, ADMIN2_PASSWORD);

      // Get user IDs
      const p1 = await api('/api/me/profile', { cookie: adminCookie });
      const p2 = await api('/api/me/profile', { cookie: admin2Cookie });
      const uid1 = p1.json?.data?.id;
      const uid2 = p2.json?.data?.id;
      assert.ok(uid1 && uid2, 'both admin profiles must resolve');

      // Get admin role ID
      const rolesResult = await api('/api/admin/roles?page=1&pageSize=100', {
        cookie: adminCookie,
      });
      const roles =
        rolesResult.json?.data?.items || rolesResult.json?.data || [];
      const adminRole = roles.find((r) => r.name === 'admin');
      if (!adminRole) {
        t2.skip('admin role not found in roles list');
        return;
      }

      // Both try to remove the other's admin role concurrently
      const results = await concurrentAll([
        () =>
          api('/api/admin/users/' + uid2 + '/roles', {
            method: 'PUT',
            cookie: adminCookie,
            body: JSON.stringify({
              roleIds: [],
              currentPassword: ADMIN_PASSWORD,
            }),
          }),
        () =>
          api('/api/admin/users/' + uid1 + '/roles', {
            method: 'PUT',
            cookie: admin2Cookie,
            body: JSON.stringify({
              roleIds: [],
              currentPassword: ADMIN2_PASSWORD,
            }),
          }),
      ]);

      const statuses = results.map((r) => (r.ok ? r.value.status : 500));
      assert.ok(
        statuses.every((status) => status === 200 || status === 409),
        'mutual removal must return business responses: ' +
          JSON.stringify(statuses)
      );
      assert.ok(
        (await activeAdminCount()) >= 1,
        'system must retain at least one active admin'
      );
      console.log('[Phase2] mutual removal statuses:', statuses);

      for (const uid of [uid1, uid2]) {
        await restoreFixtureAdmin(uid, adminRole.id);
      }
      adminCookie = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
    }
  );

  // ── 2. Same admin disabled + role removed simultaneously ────────────────
  await t.test(
    'concurrent disable and role removal preserve a global admin',
    async (t2) => {
      if (!hasTwoAdmins) {
        t2.skip('Requires two admin accounts');
        return;
      }

      const admin2Cookie = await signIn(ADMIN2_EMAIL, ADMIN2_PASSWORD);
      const p2 = await api('/api/me/profile', { cookie: admin2Cookie });
      const uid2 = p2.json?.data?.id;

      const rolesResult = await api('/api/admin/roles?page=1&pageSize=100', {
        cookie: adminCookie,
      });
      const roles =
        rolesResult.json?.data?.items || rolesResult.json?.data || [];
      const adminRole = roles.find((r) => r.name === 'admin');
      if (!adminRole) {
        t2.skip('admin role not found');
        return;
      }

      // Concurrently: disable user2 AND remove admin role from user2
      const results = await concurrentAll([
        () =>
          api('/api/admin/users/' + uid2 + '/status', {
            method: 'PATCH',
            cookie: adminCookie,
            body: JSON.stringify({
              isActive: false,
              currentPassword: ADMIN_PASSWORD,
            }),
          }),
        () =>
          api('/api/admin/users/' + uid2 + '/roles', {
            method: 'PUT',
            cookie: adminCookie,
            body: JSON.stringify({
              roleIds: [],
              currentPassword: ADMIN_PASSWORD,
            }),
          }),
      ]);

      const statuses = results.map((r) => (r.ok ? r.value.status : 500));
      console.log('[Phase2] disable+remove statuses:', statuses);
      assert.ok(
        statuses.every((status) => status === 200 || status === 409),
        'disable/remove must return business responses'
      );
      assert.ok(
        (await activeAdminCount()) >= 1,
        'system must retain at least one active admin'
      );

      await restoreFixtureAdmin(uid2, adminRole.id);
      adminCookie = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
    }
  );

  // ── 3. Expired admin assignment ─────────────────────────────────────────
  await t.test(
    'expired admin assignment no longer authorizes admin APIs',
    async (t2) => {
      if (!hasTwoAdmins) {
        t2.skip('Requires two admin accounts');
        return;
      }

      const rolesResult = await api('/api/admin/roles?page=1&pageSize=100', {
        cookie: adminCookie,
      });
      const roles =
        rolesResult.json?.data?.items || rolesResult.json?.data || [];
      const adminRole = roles.find((r) => r.name === 'admin');
      if (!adminRole) {
        t2.skip('admin role not found');
        return;
      }

      const admin2Cookie = await signIn(ADMIN2_EMAIL, ADMIN2_PASSWORD);
      const profile = await api('/api/me/profile', { cookie: admin2Cookie });
      const userId = profile.json?.data?.id;
      await database
        .update(schema.userRole)
        .set({ expiresAt: new Date(Date.now() - 1_000) })
        .where(
          and(
            eq(schema.userRole.userId, userId),
            eq(schema.userRole.roleId, adminRole.id)
          )
        );
      const denied = await api('/api/admin/roles?page=1&pageSize=100', {
        cookie: admin2Cookie,
      });
      assertStatus(denied, 403, 'expired admin role must not authorize');
      await restoreFixtureAdmin(userId, adminRole.id);
    }
  );

  // ── 4. Permission change invalidates old session ────────────────────────
  await t.test('custom role permission change revokes sessions', async (t2) => {
    if (!LEARNER_EMAIL || !LEARNER_PASSWORD) {
      t2.skip('Requires learner credentials');
      return;
    }
    const createResult = await api('/api/admin/roles', {
      method: 'POST',
      cookie: adminCookie,
      body: JSON.stringify({
        name: 'edge_test_role_' + runId('r'),
        title: 'Edge Test Role',
      }),
    });
    if (createResult.status !== 200 && createResult.status !== 201) {
      t2.skip('Cannot create custom role: ' + createResult.status);
      return;
    }
    const roleId = createResult.json?.data?.id;
    assert.ok(roleId, 'role must have an id');
    const learnerProfileCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);
    const learnerProfile = await api('/api/me/profile', {
      cookie: learnerProfileCookie,
    });
    const learnerId = learnerProfile.json?.data?.id;
    assert.ok(learnerId, 'learner profile must resolve');

    // Get permissions list
    const permsResult = await api('/api/admin/permissions', {
      cookie: adminCookie,
    });
    const perms = permsResult.json?.data?.items || [];
    const coursesRead = perms.find((p) => p.code === 'courses.read');

    // Assign permission to role
    if (coursesRead) {
      const permissionResult = await api(
        '/api/admin/roles/' + roleId + '/permissions',
        {
          method: 'PUT',
          cookie: adminCookie,
          body: JSON.stringify({
            permissionIds: [coursesRead.id],
            currentPassword: ADMIN_PASSWORD,
          }),
        }
      );
      assertStatus(permissionResult, 200, 'initial permission assignment');
    }
    const assignmentResult = await api(
      '/api/admin/users/' + learnerId + '/roles',
      {
        method: 'PUT',
        cookie: adminCookie,
        body: JSON.stringify({
          roleIds: [roleId],
          currentPassword: ADMIN_PASSWORD,
        }),
      }
    );
    assertStatus(assignmentResult, 200, 'custom role assignment');
    const staleLearnerCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);

    // Now change permissions (empty) — this should revoke sessions of affected users
    const changeResult = await api(
      '/api/admin/roles/' + roleId + '/permissions',
      {
        method: 'PUT',
        cookie: adminCookie,
        body: JSON.stringify({
          permissionIds: [],
          currentPassword: ADMIN_PASSWORD,
        }),
      }
    );
    assertStatus(changeResult, 200, 'permission change should succeed');
    const staleProfile = await api('/api/me/profile', {
      cookie: staleLearnerCookie,
    });
    assertStatus(staleProfile, 401, 'permission change must revoke sessions');

    // Cleanup: delete the test role
    await api('/api/admin/roles/' + roleId, {
      method: 'DELETE',
      cookie: adminCookie,
      body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
    });
  });

  // ── 5. Old cookie after role deletion / user disable ────────────────────
  await t.test('deleted role invalidates sessions', async (t2) => {
    if (!LEARNER_EMAIL || !LEARNER_PASSWORD) {
      t2.skip('Requires learner credentials');
      return;
    }

    // Create a custom role and assign to admin2
    const createResult = await api('/api/admin/roles', {
      method: 'POST',
      cookie: adminCookie,
      body: JSON.stringify({
        name: 'edge_del_' + runId('d'),
        title: 'Edge Delete Role',
      }),
    });
    if (createResult.status !== 200 && createResult.status !== 201) {
      t2.skip('Cannot create role');
      return;
    }
    const roleId = createResult.json?.data?.id;

    const learnerCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);
    const learnerProfile = await api('/api/me/profile', {
      cookie: learnerCookie,
    });
    const learnerId = learnerProfile.json?.data?.id;
    const assignmentResult = await api(
      '/api/admin/users/' + learnerId + '/roles',
      {
        method: 'PUT',
        cookie: adminCookie,
        body: JSON.stringify({
          roleIds: [roleId],
          currentPassword: ADMIN_PASSWORD,
        }),
      }
    );
    assertStatus(assignmentResult, 200, 'role assignment before deletion');
    const staleLearnerCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);

    // Delete the role — sessions of users with this role should be revoked
    const delResult = await api('/api/admin/roles/' + roleId, {
      method: 'DELETE',
      cookie: adminCookie,
      body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
    });
    assertStatus(delResult, 200, 'role deletion should succeed');
    const staleProfile = await api('/api/me/profile', {
      cookie: staleLearnerCookie,
    });
    assertStatus(staleProfile, 401, 'role deletion must revoke sessions');
  });

  // ── 6. Self-deactivation forbidden ──────────────────────────────────────
  await t.test('admin cannot disable themselves', async () => {
    const p = await api('/api/me/profile', { cookie: adminCookie });
    const uid = p.json?.data?.id;

    const r = await api('/api/admin/users/' + uid + '/status', {
      method: 'PATCH',
      cookie: adminCookie,
      body: JSON.stringify({
        isActive: false,
        currentPassword: ADMIN_PASSWORD,
      }),
    });
    assertStatus(r, 409, 'self-deactivation must return 409');
    const env = assertEnvelope(r, 'self-deactivation');
    assert.equal(env.code, 'SELF_DEACTIVATION_FORBIDDEN');
  });

  // ── 7. Atomic rollback: permission update failure ───────────────────────
  await t.test(
    'permission update with invalid IDs rolls back cleanly',
    async () => {
      const createResult = await api('/api/admin/roles', {
        method: 'POST',
        cookie: adminCookie,
        body: JSON.stringify({
          name: 'edge_rb_' + runId('rb'),
          title: 'Edge Rollback Role',
        }),
      });
      if (createResult.status !== 200 && createResult.status !== 201) {
        return;
      }
      const roleId = createResult.json?.data?.id;

      // Try to assign a non-existent permission ID
      const r = await api('/api/admin/roles/' + roleId + '/permissions', {
        method: 'PUT',
        cookie: adminCookie,
        body: JSON.stringify({
          permissionIds: ['nonexistent-perm-id-00000'],
          currentPassword: ADMIN_PASSWORD,
        }),
      });
      // Should fail with 404 (PERMISSION_NOT_FOUND)
      assert.ok(
        [400, 404].includes(r.status),
        'invalid perm ID should fail, got ' + r.status
      );

      // Verify role permissions are unchanged (empty)
      const after = await api('/api/admin/roles/' + roleId + '/permissions', {
        cookie: adminCookie,
      });
      assertStatus(after, 200, 'role permissions readable after failed update');
      const permIds = after.json?.data?.permissionIds || [];
      assert.equal(
        permIds.length,
        0,
        'no permissions should persist after rollback'
      );

      // Cleanup
      await api('/api/admin/roles/' + roleId, {
        method: 'DELETE',
        cookie: adminCookie,
        body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
      });
    }
  );

  // ── 8. Custom role with admin.access cannot bypass admin gate ───────────
  await t.test(
    'custom role with admin.access still requires system admin role',
    async (t2) => {
      if (!LEARNER_EMAIL || !LEARNER_PASSWORD) {
        t2.skip('Requires learner credentials');
        return;
      }
      // The system design requires ROLES.ADMIN (system role) for admin endpoints.
      // A custom role that happens to have admin.access permission should NOT
      // grant access to admin-only endpoints (requireAdminPermission checks role name).
      const createResult = await api('/api/admin/roles', {
        method: 'POST',
        cookie: adminCookie,
        body: JSON.stringify({
          name: 'edge_fake_admin_' + runId('fa'),
          title: 'Fake Admin',
        }),
      });
      if (createResult.status !== 200 && createResult.status !== 201) {
        t2.skip('Cannot create role');
        return;
      }
      const roleId = createResult.json?.data?.id;

      // Assign admin.access permission to this custom role
      const permsResult = await api('/api/admin/permissions', {
        cookie: adminCookie,
      });
      const perms = permsResult.json?.data?.items || [];
      const adminAccess = perms.find((p) => p.code === 'admin.access');
      assert.ok(adminAccess, 'admin.access permission must exist');
      const permissionResult = await api(
        '/api/admin/roles/' + roleId + '/permissions',
        {
          method: 'PUT',
          cookie: adminCookie,
          body: JSON.stringify({
            permissionIds: [adminAccess.id],
            currentPassword: ADMIN_PASSWORD,
          }),
        }
      );
      assertStatus(permissionResult, 200, 'fake admin permission assignment');
      const learnerCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);
      const learnerProfile = await api('/api/me/profile', {
        cookie: learnerCookie,
      });
      const learnerId = learnerProfile.json?.data?.id;
      const assignmentResult = await api(
        '/api/admin/users/' + learnerId + '/roles',
        {
          method: 'PUT',
          cookie: adminCookie,
          body: JSON.stringify({
            roleIds: [roleId],
            currentPassword: ADMIN_PASSWORD,
          }),
        }
      );
      assertStatus(assignmentResult, 200, 'fake admin role assignment');
      const fakeAdminCookie = await signIn(LEARNER_EMAIL, LEARNER_PASSWORD);
      const denied = await api('/api/admin/roles?page=1&pageSize=100', {
        cookie: fakeAdminCookie,
      });
      assertStatus(
        denied,
        403,
        'custom admin.access must not bypass admin gate'
      );

      // Cleanup
      await api('/api/admin/roles/' + roleId, {
        method: 'DELETE',
        cookie: adminCookie,
        body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
      });
    }
  );

  // ── 9. System role immutability ─────────────────────────────────────────
  await t.test('system admin role cannot be deleted', async () => {
    const rolesResult = await api('/api/admin/roles?page=1&pageSize=100', {
      cookie: adminCookie,
    });
    const roles = rolesResult.json?.data?.items || rolesResult.json?.data || [];
    const adminRole = roles.find((r) => r.name === 'admin');
    if (!adminRole) return;

    const r = await api('/api/admin/roles/' + adminRole.id, {
      method: 'DELETE',
      cookie: adminCookie,
      body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
    });
    assertStatus(r, 409, 'system role deletion must return 409');
  });

  await t.test('system admin role permissions cannot be modified', async () => {
    const rolesResult = await api('/api/admin/roles?page=1&pageSize=100', {
      cookie: adminCookie,
    });
    const roles = rolesResult.json?.data?.items || rolesResult.json?.data || [];
    const adminRole = roles.find((r) => r.name === 'admin');
    if (!adminRole) return;

    const r = await api('/api/admin/roles/' + adminRole.id + '/permissions', {
      method: 'PUT',
      cookie: adminCookie,
      body: JSON.stringify({
        permissionIds: [],
        currentPassword: ADMIN_PASSWORD,
      }),
    });
    assertStatus(r, 409, 'system role permission change must return 409');
  });

  // ── 10. Audit trail atomicity ───────────────────────────────────────────
  await t.test('role change produces audit log atomically', async () => {
    const createResult = await api('/api/admin/roles', {
      method: 'POST',
      cookie: adminCookie,
      body: JSON.stringify({
        name: 'edge_audit_' + runId('au'),
        title: 'Edge Audit Role',
      }),
    });
    if (createResult.status !== 201) return;
    const roleId = createResult.json?.data?.id;

    // Check audit logs contain the role creation
    const auditResult = await api('/api/admin/audit-logs?page=1&pageSize=5', {
      cookie: adminCookie,
    });
    assertStatus(auditResult, 200, 'audit logs readable');
    const items = auditResult.json?.data?.items || [];
    const found = items.some(
      (item) => item.resourceType === 'role' && item.resourceId === roleId
    );
    assert.ok(found, 'audit log must contain role creation entry');

    // Cleanup
    await api('/api/admin/roles/' + roleId, {
      method: 'DELETE',
      cookie: adminCookie,
      body: JSON.stringify({ currentPassword: ADMIN_PASSWORD }),
    });
  });
});
