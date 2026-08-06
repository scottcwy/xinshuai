import { expect, test, type Page, type Route } from '@playwright/test';

import { E2E_EMAILS, E2E_PASSWORD, signIn } from './-flow-helpers';

const ADMIN_PERMISSIONS = {
  managementRoles: ['admin'],
  permissionCodes: [
    'admin.access',
    'roles.read',
    'roles.write',
    'roles.delete',
    'roles.permissions.write',
    'courses.read',
    'courses.write',
    'assignments.read',
    'users.read',
    'users.roles.write',
  ],
};
const ADMIN_PAGE_TIMEOUT = 15_000;

const role = {
  id: 'role-custom',
  name: 'custom-role',
  title: '初始角色',
  description: '初始描述',
  status: 'active',
  isSystem: false,
  permissionIds: [],
};

const userRoles = {
  'role-a': {
    roleId: 'role-a',
    roleName: 'role-a',
    roleTitle: '角色 A',
    expiresAt: null,
  },
  'role-b': {
    roleId: 'role-b',
    roleName: 'role-b',
    roleTitle: '角色 B',
    expiresAt: null,
  },
};

function envelope(data: unknown) {
  return {
    code: 0,
    message: 'ok',
    data,
  };
}

function errorEnvelope(code: string, message: string) {
  return {
    code,
    message,
  };
}

async function adminLogin(page: Page) {
  await page.route('**/api/me/permissions', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(envelope(ADMIN_PERMISSIONS)),
    })
  );
  await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin/);
}

async function mockRoleList(page: Page) {
  await page.route('**/api/admin/roles**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET' || url.pathname !== '/api/admin/roles') {
      return route.continue();
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        envelope({
          items: [role],
          total: 1,
          page: 1,
          pageSize: 10,
        })
      ),
    });
  });
}

function userData(roleIds: string[]) {
  return {
    id: 'user-1',
    name: '测试用户',
    email: 'user-1@example.test',
    emailVerified: true,
    isActive: true,
    image: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    roles: roleIds.map((roleId) => userRoles[roleId as keyof typeof userRoles]),
  };
}

async function mockUserDetail(
  page: Page,
  options: {
    onUserRead?: (count: number) => string[];
    onRolePut?: (route: Route, count: number) => Promise<void> | void;
  } = {}
) {
  let userReadCount = 0;
  let rolePutCount = 0;

  await page.route('**/api/admin/users/user-1**', (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (
      request.method() === 'GET' &&
      url.pathname === '/api/admin/users/user-1'
    ) {
      userReadCount += 1;
      const roleIds = options.onUserRead?.(userReadCount) ?? ['role-a'];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(envelope(userData(roleIds))),
      });
    }

    if (
      request.method() === 'PUT' &&
      url.pathname === '/api/admin/users/user-1/roles'
    ) {
      rolePutCount += 1;
      return options.onRolePut?.(route, rolePutCount);
    }

    return route.continue();
  });

  await page.route('**/api/admin/roles**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET' || url.pathname !== '/api/admin/roles') {
      return route.continue();
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        envelope({
          items: [
            {
              ...role,
              id: 'role-a',
              name: 'role-a',
              title: '角色 A',
            },
            {
              ...role,
              id: 'role-b',
              name: 'role-b',
              title: '角色 B',
            },
          ],
          total: 2,
          page: 1,
          pageSize: 100,
        })
      ),
    });
  });

  return {
    get userReadCount() {
      return userReadCount;
    },
    get rolePutCount() {
      return rolePutCount;
    },
  };
}

const course = {
  id: 'course-1',
  title: '初始课程',
  category: '工程实践',
  excerpt: '初始简介',
  contentHtml: '<p>初始正文</p>',
  coverAssetId: null,
  accessPolicy: 'restricted',
  accessDays: 30,
  isPublished: false,
  draftVersion: 7,
  publishedVersionId: null,
  publishedVersion: null,
  publishedDraftVersion: null,
  publishedAt: null,
  hasUnpublishedChanges: false,
  sortOrder: 2,
  createdBy: 'admin-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  chapters: [],
};

const chapter = {
  id: 'chapter-1',
  courseId: 'course-1',
  title: '初始章节',
  sortOrder: 3,
  unlockDay: 5,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  lessons: [],
};

const lesson = {
  id: 'lesson-1',
  chapterId: 'chapter-1',
  title: '初始小节',
  description: '初始描述',
  videoAssetId: 'video-1',
  assignmentId: 'assignment-1',
  isRequired: false,
  sortOrder: 4,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

async function mockCourseDetail(page: Page) {
  const patchBodies = {
    course: [] as unknown[],
    chapter: [] as unknown[],
    lesson: [] as unknown[],
  };

  await page.route('**/api/admin/courses/course-1**', (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (
      request.method() === 'GET' &&
      url.pathname === '/api/admin/courses/course-1'
    ) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(envelope(course)),
      });
    }

    if (
      request.method() === 'PATCH' &&
      url.pathname === '/api/admin/courses/course-1'
    ) {
      patchBodies.course.push(request.postDataJSON());
      const saved = patchBodies.course.length > 1;
      return route.fulfill({
        status: saved ? 200 : 500,
        contentType: 'application/json',
        body: JSON.stringify(
          saved
            ? envelope({ ...course, title: '更新课程' })
            : errorEnvelope('INTERNAL_ERROR', '模拟课程保存失败')
        ),
      });
    }

    return route.continue();
  });

  await page.route('**/api/admin/courses/course-1/chapters', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(envelope([chapter])),
    })
  );

  await page.route('**/api/admin/courses/course-1/assignments**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        envelope({
          items: [
            {
              id: 'assignment-1',
              courseId: 'course-1',
              name: '初始作业',
              currentVersionId: null,
              currentVersionNo: null,
              publishedVersionId: null,
              isPublished: false,
              hasUnpublishedChanges: false,
              availableFrom: null,
              dueAt: null,
              maxAttempts: null,
              lessonCount: 1,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 100,
        })
      ),
    })
  );

  await page.route('**/api/admin/courses/course-1/teachers', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(envelope([])),
    })
  );

  await page.route('**/api/admin/chapters/chapter-1/lessons', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(envelope([lesson])),
    })
  );

  await page.route('**/api/admin/chapters/chapter-1', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      request.method() !== 'PATCH' ||
      url.pathname !== '/api/admin/chapters/chapter-1'
    ) {
      return route.continue();
    }

    patchBodies.chapter.push(request.postDataJSON());
    const saved = patchBodies.chapter.length > 1;
    return route.fulfill({
      status: saved ? 200 : 500,
      contentType: 'application/json',
      body: JSON.stringify(
        saved
          ? envelope({ ...chapter, title: '更新章节' })
          : errorEnvelope('INTERNAL_ERROR', '模拟章节保存失败')
      ),
    });
  });

  await page.route('**/api/admin/lessons/lesson-1', (route) => {
    const request = route.request();
    if (request.method() !== 'PATCH') return route.continue();

    patchBodies.lesson.push(request.postDataJSON());
    const saved = patchBodies.lesson.length > 1;
    return route.fulfill({
      status: saved ? 200 : 500,
      contentType: 'application/json',
      body: JSON.stringify(
        saved
          ? envelope({ ...lesson, description: '更新描述' })
          : errorEnvelope('INTERNAL_ERROR', '模拟小节保存失败')
      ),
    });
  });

  return patchBodies;
}

test.describe('admin form runtime regressions', () => {
  test('role edit repopulates, keeps failed input, retries the same changed payload, and trims no-op values', async ({
    page,
  }) => {
    await adminLogin(page);
    await mockRoleList(page);

    const patchBodies: unknown[] = [];
    await page.route('**/api/admin/roles/role-custom', (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      patchBodies.push(route.request().postDataJSON());
      return route.fulfill({
        status: patchBodies.length === 1 ? 500 : 200,
        contentType: 'application/json',
        body: JSON.stringify(
          patchBodies.length === 1
            ? errorEnvelope('INTERNAL_ERROR', '模拟保存失败')
            : envelope({ ...role, title: '新标题' })
        ),
      });
    });

    await page.goto('/admin/roles');
    await expect(page.getByText(role.title, { exact: true })).toBeVisible({
      timeout: ADMIN_PAGE_TIMEOUT,
    });
    await page.getByRole('button', { name: `编辑 ${role.title}` }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#name')).toHaveValue(role.name);
    await expect(dialog.locator('#title')).toHaveValue(role.title);
    await expect(dialog.locator('#description')).toHaveValue(role.description);

    await dialog.locator('#title').fill('新标题');
    await dialog.getByRole('button', { name: '保存' }).click();
    await expect(dialog.getByRole('alert')).toContainText('操作失败');
    await expect(dialog.locator('#title')).toHaveValue('新标题');
    await dialog.getByRole('button', { name: '重试' }).click();
    await expect(dialog).toBeHidden();
    expect(patchBodies).toEqual([{ title: '新标题' }, { title: '新标题' }]);

    await page.getByRole('button', { name: `编辑 ${role.title}` }).click();
    const noOpDialog = page.getByRole('dialog');
    await noOpDialog.locator('#title').fill(`  ${role.title}  `);
    await noOpDialog.locator('#description').fill(`  ${role.description}  `);
    await noOpDialog.getByRole('button', { name: '保存' }).click();
    await expect(noOpDialog).toBeHidden();
    expect(patchBodies).toEqual([{ title: '新标题' }, { title: '新标题' }]);
  });

  test('course, chapter, and lesson edit dialogs repopulate and keep changed payloads after failures', async ({
    page,
  }) => {
    await adminLogin(page);
    const patchBodies = await mockCourseDetail(page);

    await page.goto('/admin/courses/course-1');
    await expect(page.getByRole('heading', { name: course.title })).toBeVisible(
      { timeout: ADMIN_PAGE_TIMEOUT }
    );
    await expect(
      page.getByRole('heading', { name: chapter.title })
    ).toBeVisible({ timeout: ADMIN_PAGE_TIMEOUT });
    await expect(page.getByText(lesson.title, { exact: true })).toBeVisible({
      timeout: ADMIN_PAGE_TIMEOUT,
    });

    await page.getByRole('button', { name: '编辑课程' }).click();
    const courseDialog = page.getByRole('dialog', { name: '编辑课程' });
    await expect(courseDialog.locator('#title')).toHaveValue(course.title);
    await expect(courseDialog.locator('#category')).toHaveValue(
      course.category
    );
    await expect(courseDialog.locator('#excerpt')).toHaveValue(course.excerpt);
    await expect(courseDialog.locator('#contentHtml')).toHaveValue(
      course.contentHtml
    );
    await expect(courseDialog.locator('#accessPolicy')).toContainText('受限');
    await expect(courseDialog.locator('#accessDays')).toHaveValue('30');
    await expect(courseDialog.locator('#sortOrder')).toHaveValue('2');

    await courseDialog.locator('#title').fill('更新课程');
    await courseDialog.getByRole('button', { name: '保存草稿' }).click();
    await expect(page.getByRole('alert')).toContainText('课程更新失败');
    await expect(courseDialog.locator('#title')).toHaveValue('更新课程');
    await page.getByRole('button', { name: '重试' }).click();
    await expect(courseDialog).toBeHidden();
    expect(patchBodies.course).toEqual([
      { title: '更新课程', expectedDraftVersion: 7 },
      { title: '更新课程', expectedDraftVersion: 7 },
    ]);

    await page.getByRole('button', { name: '编辑章节' }).click();
    const chapterDialog = page.getByRole('dialog', { name: '编辑章节' });
    await expect(chapterDialog.locator('#title')).toHaveValue(chapter.title);
    await expect(chapterDialog.locator('#sortOrder')).toHaveValue('3');
    await expect(chapterDialog.locator('#unlockDay')).toHaveValue('5');

    await chapterDialog.locator('#title').fill('更新章节');
    await chapterDialog.getByRole('button', { name: '保存章节' }).click();
    await expect(chapterDialog.getByRole('alert')).toContainText(
      '章节更新失败'
    );
    await expect(chapterDialog.locator('#title')).toHaveValue('更新章节');
    await chapterDialog.getByRole('button', { name: '重试' }).click();
    await expect(chapterDialog).toBeHidden();
    expect(patchBodies.chapter).toEqual([
      { title: '更新章节', expectedDraftVersion: 7 },
      { title: '更新章节', expectedDraftVersion: 7 },
    ]);

    await page.getByRole('button', { name: '编辑小节' }).click();
    const lessonDialog = page.getByRole('dialog', { name: '编辑小节' });
    await expect(lessonDialog.locator('#title')).toHaveValue(lesson.title);
    await expect(lessonDialog.locator('#description')).toHaveValue(
      lesson.description
    );
    const videoAssetButton = lessonDialog.getByRole('button', {
      name: '选择已就绪视频资产',
    });
    await expect(videoAssetButton).toContainText(lesson.videoAssetId);
    await expect(lessonDialog.locator('#assignmentId')).toContainText(
      lesson.assignmentId
    );
    await expect(lessonDialog.locator('#isRequired')).toContainText('no');
    await expect(lessonDialog.locator('#sortOrder')).toHaveValue('4');

    await lessonDialog.locator('#description').fill('更新描述');
    await lessonDialog.getByRole('button', { name: '保存小节' }).click();
    await expect(lessonDialog.getByRole('alert')).toContainText('小节更新失败');
    await expect(lessonDialog.locator('#description')).toHaveValue('更新描述');
    await lessonDialog.getByRole('button', { name: '重试' }).click();
    await expect(lessonDialog).toBeHidden();
    expect(patchBodies.lesson).toEqual([
      { description: '更新描述', expectedDraftVersion: 7 },
      { description: '更新描述', expectedDraftVersion: 7 },
    ]);
  });

  test('user roles compare against the open snapshot after a conflict reload and do not PUT an unchanged form', async ({
    page,
  }) => {
    await adminLogin(page);
    const state = await mockUserDetail(page, {
      onUserRead: (count) => (count === 1 ? ['role-a'] : ['role-b']),
      onRolePut: (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify(
            errorEnvelope('VERSION_CONFLICT', '用户角色已被其他操作修改')
          ),
        }),
    });

    await page.goto('/admin/users/user-1');
    await expect(page.getByRole('heading', { name: '测试用户' })).toBeVisible({
      timeout: ADMIN_PAGE_TIMEOUT,
    });
    await page.getByRole('button', { name: '管理用户角色' }).click();
    const dialog = page.getByRole('dialog');
    const roleA = dialog.getByRole('checkbox', { name: '选择角色 角色 A' });
    const roleB = dialog.getByRole('checkbox', { name: '选择角色 角色 B' });
    await expect(roleA).toBeChecked();
    await roleA.uncheck();
    await roleB.check();
    await dialog.locator('#currentPassword').fill('current-password');
    await dialog.getByRole('button', { name: '保存角色' }).click();
    await expect(dialog.getByRole('alert')).toContainText('发生冲突');

    await dialog.getByRole('button', { name: '重新加载' }).click();
    await expect.poll(() => state.userReadCount).toBeGreaterThan(1);

    await roleB.uncheck();
    await roleA.check();
    await dialog.getByRole('button', { name: '保存角色' }).click();
    await expect(dialog).toBeHidden();
    expect(state.rolePutCount).toBe(1);
  });

  test('user role save sends the snapshot and preserves changed input on a conflict', async ({
    page,
  }) => {
    await adminLogin(page);
    const bodies: unknown[] = [];
    await mockUserDetail(page, {
      onRolePut: (route) => {
        bodies.push(route.request().postDataJSON());
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify(
            errorEnvelope('VERSION_CONFLICT', '用户角色已被其他操作修改')
          ),
        });
      },
    });

    await page.goto('/admin/users/user-1');
    await page.getByRole('button', { name: '管理用户角色' }).click();
    const dialog = page.getByRole('dialog');
    const roleA = dialog.getByRole('checkbox', { name: '选择角色 角色 A' });
    const roleB = dialog.getByRole('checkbox', { name: '选择角色 角色 B' });
    await roleA.uncheck();
    await roleB.check();
    await dialog.locator('#currentPassword').fill('current-password');
    await dialog.getByRole('button', { name: '保存角色' }).click();

    await expect(dialog.getByRole('alert')).toContainText('发生冲突');
    await expect(
      dialog.getByText('用户角色已被其他操作修改', { exact: true })
    ).toBeVisible();
    await expect(roleA).not.toBeChecked();
    await expect(roleB).toBeChecked();
    await expect(dialog.locator('#currentPassword')).toHaveValue(
      'current-password'
    );
    expect(bodies).toEqual([
      {
        roleIds: ['role-b'],
        expectedRoleIds: ['role-a'],
        currentPassword: 'current-password',
      },
    ]);
  });
});
