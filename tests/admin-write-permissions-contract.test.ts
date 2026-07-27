import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function read(path: string) {
  return readFile(new URL(path, root), 'utf8');
}

const writePermissionCases = [
  ['cases.tsx', 'site-content.write', 'createOpen'],
  ['team.tsx', 'site-content.write', 'createOpen'],
  ['brand.tsx', 'site-content.write', 'createOpen'],
  ['social-links.tsx', 'site-content.write', 'createOpen'],
  ['inquiries.tsx', 'inquiries.write', 'deleteMutation'],
  ['alerts.tsx', 'alerts.write', 'resolveMutation'],
  ['course-access.tsx', 'course-access.write', 'grantMutation'],
  ['course-orders.tsx', 'course-orders.write', 'createMutation'],
  ['media.tsx', 'media.write', 'uploadMutation'],
  ['media-tasks.tsx', 'media.write', 'retryMutation'],
] as const;

for (const [file, permission, mutationMarker] of writePermissionCases) {
  test(`${file} gates write controls with ${permission}`, async () => {
    const source = await read(`src/routes/admin/${file}`);

    assert.match(source, /useUserPermissions/);
    assert.match(
      source,
      new RegExp(`hasPermission\\('${permission.replace('.', '\\.')}'\\)`)
    );
    assert.match(source, new RegExp(mutationMarker));
    assert.match(source, /canWrite/);
  });
}

test('shared read-only notice explains a read permission without enabling writes', async () => {
  const state = await read('src/components/admin/admin-state.tsx');

  assert.match(state, /export function AdminReadOnlyNotice/);
  assert.match(state, /只有读取权限/);
  assert.match(state, /role="status"/);
});

test('course and site-content editors expose read-only state without guessing permissions', async () => {
  const courses = await read('src/routes/admin/courses/index.tsx');
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const content = await read('src/routes/admin/-site-content-page.tsx');

  assert.match(courses, /hasPermission\('courses\.write'\)/);
  assert.match(courses, /AdminReadOnlyNotice/);
  assert.match(detail, /hasPermission\('courses\.write'\)/);
  assert.match(detail, /AdminReadOnlyNotice/);
  assert.match(content, /hasPermission\('site-content\.write'\)/);
  assert.match(content, /hasPermission\('site-content\.publish'\)/);
  assert.match(content, /AdminReadOnlyNotice/);
  assert.match(content, /发布入口已禁用/);
});

test('grading and RBAC pages expose read-only state when writes are absent', async () => {
  const grading = await read('src/routes/admin/grading.tsx');
  const roles = await read('src/routes/admin/roles.tsx');

  assert.match(grading, /hasPermission\('submissions\.review'\)/);
  assert.match(grading, /AdminReadOnlyNotice/);
  assert.match(roles, /hasPermission\('roles\.write'\)/);
  assert.match(roles, /hasPermission\('roles\.delete'\)/);
  assert.match(roles, /hasPermission\('roles\.permissions\.write'\)/);
  assert.match(roles, /AdminReadOnlyNotice/);
});
