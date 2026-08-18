/**
 * 后台学员课程观看进度明细 E2E：
 *
 *   admin: 建课（受限，2 章节 × 3 个视频小节）→ 绑定教师 → 发布 →
 *          授权 E2E Learner；另建一门未绑定教师的课程用于教师隔离断言
 *   learner: PUT /api/me/lessons/{id}/progress 上报已知位置（含完成标记）
 *   admin: /admin/learner-progress 查看详情 → 断言百分比、完成标记、
 *          未观看、pageSize=2 跨页章节分组
 *   teacher: 只能读自己绑定的课程详情（403 未绑定 / 404 无访问事实学员）
 *
 * 视频小节绑定依赖 `scripts/prepare-playwright-seed.mts` 预置的 3 个 ready
 * 视频资产（时长 100/200/300 秒，模拟 R2 对象由 playwright-server.mjs 恢复）。
 */
import { expect, test, type Page } from '@playwright/test';

import {
  E2E_EMAILS,
  E2E_PASSWORD,
  signIn,
  uniqueSuffix,
} from './-flow-helpers';

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const RUN = uniqueSuffix();
const COURSE_TITLE = `E2E 进度课程 ${RUN}`;
const TEACHER_ONLY_COURSE_TITLE = `E2E 教师隔离课程 ${RUN}`;
const CHAPTER_1_TITLE = `E2E 进度章节一 ${RUN}`;
const CHAPTER_2_TITLE = `E2E 进度章节二 ${RUN}`;
const LESSON_1_TITLE = `E2E 进度小节一 ${RUN}`;
const LESSON_2_TITLE = `E2E 进度小节二 ${RUN}`;
const LESSON_3_TITLE = `E2E 进度小节三 ${RUN}`;
// 与 scripts/prepare-playwright-seed.mts 的 READY_VIDEO_SEEDS 对应。
const VIDEO_TITLES = ['E2E 就绪视频 A', 'E2E 就绪视频 B', 'E2E 就绪视频 C'];

let courseId = '';
let teacherOnlyCourseId = '';
let learnerId = '';
let teacherUserId = '';
let lessonIds: string[] = [];

async function adminLogin(page: Page): Promise<void> {
  await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin/);
}

async function createRestrictedCourse(
  page: Page,
  title: string
): Promise<string> {
  await page.goto('/admin/courses');
  await page.getByRole('button', { name: '创建课程' }).click();
  const createDialog = page.getByRole('dialog');
  await createDialog.locator('#title').fill(title);
  await createDialog.locator('#category').fill('E2E 分类');
  await createDialog.locator('#excerpt').fill('E2E 观看进度课程简介');
  await createDialog.locator('#contentHtml').fill('<p>课程正文</p>');
  await createDialog.locator('#accessPolicy').click();
  await page.getByRole('option', { name: '受限' }).click();
  await createDialog.getByRole('button', { name: '保存草稿' }).click();
  await expect(page.getByRole('link', { name: title }).first()).toBeVisible();
  await page.getByRole('link', { name: title }).first().click();
  await expect(page).toHaveURL(/\/admin\/courses\/[^/]+$/);
  return new URL(page.url()).pathname.split('/').pop()!;
}

async function addChapter(
  page: Page,
  title: string,
  sortOrder: string
): Promise<void> {
  await page.getByRole('button', { name: '新增章节' }).click();
  const chapterDialog = page.getByRole('dialog');
  await chapterDialog.locator('#title').fill(title);
  await chapterDialog.locator('#sortOrder').fill(sortOrder);
  await chapterDialog.getByRole('button', { name: '保存章节' }).click();
  await expect(chapterDialog).toBeHidden();
  await expect(page.getByText(title).first()).toBeVisible();
}

async function addVideoLesson(
  page: Page,
  chapterTitle: string,
  lessonTitle: string,
  videoTitle: string,
  sortOrder: string
): Promise<void> {
  const chapterBlock = page
    .getByText(chapterTitle, { exact: true })
    .locator('xpath=ancestor::div[contains(@class,"rounded-lg border p-4")]');
  await chapterBlock.getByRole('button', { name: '新增小节' }).click();
  const lessonDialog = page.getByRole('dialog').filter({ hasText: '新增小节' });
  await lessonDialog.locator('#title').fill(lessonTitle);
  await lessonDialog.locator('#sortOrder').fill(sortOrder);
  await lessonDialog
    .getByRole('button', { name: '选择已就绪视频资产' })
    .click();
  const pickerDialog = page
    .getByRole('dialog')
    .filter({ hasText: '选择视频资产' });
  await expect(
    pickerDialog.getByRole('option', { name: new RegExp(videoTitle) })
  ).toBeVisible();
  await pickerDialog
    .getByRole('option', { name: new RegExp(videoTitle) })
    .click();
  await expect(pickerDialog).toBeHidden();
  await lessonDialog.getByRole('button', { name: '保存小节' }).click();
  await expect(lessonDialog).toBeHidden();
  await expect(
    page.getByText(lessonTitle, { exact: true }).first()
  ).toBeVisible();
}

async function bindTeacher(page: Page): Promise<void> {
  await page.getByRole('button', { name: '编辑绑定' }).click();
  const teacherDialog = page.getByRole('dialog');
  await teacherDialog
    .locator('#teacher-candidate-search')
    .fill(E2E_EMAILS.teacher);
  await expect(
    teacherDialog.getByRole('checkbox', { name: /选择教师/ })
  ).toBeVisible();
  await teacherDialog.getByRole('checkbox', { name: /选择教师/ }).check();
  await teacherDialog.getByRole('button', { name: '保存绑定' }).click();
  await expect(page.getByText(E2E_EMAILS.teacher).first()).toBeVisible();
}

async function resolveUserId(page: Page, email: string): Promise<string> {
  const usersResponse = await page.request.get(
    `/api/admin/users?page=1&pageSize=20&search=${encodeURIComponent(email)}`
  );
  expect(usersResponse.status()).toBe(200);
  const usersBody = (await usersResponse.json()) as {
    data: { items: Array<{ id: string; email: string }> };
  };
  const user = usersBody.data.items.find((item) => item.email === email);
  expect(user).toBeTruthy();
  return user!.id;
}

async function grantLearnerAccess(page: Page): Promise<void> {
  await page.goto('/admin/course-access');
  await page.locator('#course-access-course').click();
  await page.getByRole('option', { name: new RegExp(COURSE_TITLE) }).click();
  await page.getByRole('button', { name: '人工赠送资格' }).click();
  const grantDialog = page.getByRole('dialog');
  await grantDialog
    .locator('#course-access-user-search')
    .fill(E2E_EMAILS.learner);
  await grantDialog.locator('#course-access-user-select').click();
  const learnerOption = page.getByRole('option', {
    name: new RegExp(E2E_EMAILS.learner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  });
  await expect(learnerOption).toBeVisible({ timeout: 10_000 });
  await learnerOption.click();
  await grantDialog.locator('#days').fill('30');
  await grantDialog.locator('#reason').fill('E2E 观看进度测试');
  await grantDialog.getByRole('button', { name: '创建资格' }).click();
  await expect(page.getByText('课程访问资格已创建').first()).toBeVisible();
}

async function collectLessonIds(page: Page): Promise<string[]> {
  const chaptersResponse = await page.request.get(
    `/api/admin/courses/${courseId}/chapters`
  );
  expect(chaptersResponse.status()).toBe(200);
  const chapters = (await chaptersResponse.json()) as {
    data: Array<{ id: string; title: string; sortOrder: number }>;
  };
  const ids: string[] = [];
  const expectedTitles = [LESSON_1_TITLE, LESSON_2_TITLE, LESSON_3_TITLE];
  for (const chapter of [...chapters.data].sort(
    (left, right) => left.sortOrder - right.sortOrder
  )) {
    const lessonsResponse = await page.request.get(
      `/api/admin/chapters/${chapter.id}/lessons`
    );
    expect(lessonsResponse.status()).toBe(200);
    const lessons = (await lessonsResponse.json()) as {
      data: Array<{
        id: string;
        title: string;
        sortOrder: number;
        videoAssetId: string | null;
      }>;
    };
    for (const lesson of [...lessons.data].sort(
      (left, right) => left.sortOrder - right.sortOrder
    )) {
      if (!expectedTitles.includes(lesson.title)) continue;
      expect(lesson.videoAssetId, lesson.title).toBeTruthy();
      ids.push(lesson.id);
    }
  }
  expect(ids).toHaveLength(3);
  return ids;
}

test('admin 建课（2 章节 × 3 视频小节）→ 绑定教师 → 发布 → 授权学员', async ({
  page,
}) => {
  await adminLogin(page);

  courseId = await createRestrictedCourse(page, COURSE_TITLE);
  expect(courseId).toBeTruthy();

  await addChapter(page, CHAPTER_1_TITLE, '0');
  await addVideoLesson(
    page,
    CHAPTER_1_TITLE,
    LESSON_1_TITLE,
    VIDEO_TITLES[0]!,
    '0'
  );
  await addVideoLesson(
    page,
    CHAPTER_1_TITLE,
    LESSON_2_TITLE,
    VIDEO_TITLES[1]!,
    '1'
  );
  await addChapter(page, CHAPTER_2_TITLE, '1');
  await addVideoLesson(
    page,
    CHAPTER_2_TITLE,
    LESSON_3_TITLE,
    VIDEO_TITLES[2]!,
    '0'
  );

  await bindTeacher(page);

  await page.getByRole('button', { name: '发布课程' }).click();
  await expect(page.getByText('课程已发布').first()).toBeVisible();

  learnerId = await resolveUserId(page, E2E_EMAILS.learner);
  teacherUserId = await resolveUserId(page, E2E_EMAILS.teacher);

  await grantLearnerAccess(page);

  lessonIds = await collectLessonIds(page);
  expect(lessonIds).toHaveLength(3);
});

test('admin 建第二门课程（不绑定教师）供教师隔离断言', async ({ page }) => {
  await adminLogin(page);
  teacherOnlyCourseId = await createRestrictedCourse(
    page,
    TEACHER_ONLY_COURSE_TITLE
  );
  expect(teacherOnlyCourseId).toBeTruthy();
  expect(teacherOnlyCourseId).not.toBe(courseId);
});

test('学员端上报观看位置（含完成标记）', async ({ page }) => {
  await signIn(page, E2E_EMAILS.learner, E2E_PASSWORD, /\/learn/);
  const origin = new URL(page.url()).origin;
  expect(lessonIds).toHaveLength(3);

  const report = async (
    lessonId: string,
    body: Record<string, unknown>
  ): Promise<void> => {
    const response = await page.request.put(
      `/api/me/lessons/${lessonId}/progress`,
      { headers: { origin }, data: body }
    );
    expect(
      response.status(),
      `progress PUT ${lessonId}: ${await response.text()}`
    ).toBe(200);
  };

  // 视频 A：100 秒 → 50 秒 = 50%
  await report(lessonIds[0]!, { positionSeconds: 50 });
  // 视频 B：200 秒 → 150 秒 = 75%，并标记完成
  await report(lessonIds[1]!, { positionSeconds: 150, completed: true });
  // 视频 C：不观看
});

test('后台查看详情：百分比 + 完成标记 + 未观看 + pageSize=2 跨页章节分组', async ({
  page,
}) => {
  await adminLogin(page);

  await page.goto('/admin/learner-progress');
  await page.getByRole('combobox', { name: '课程筛选' }).click();
  await page.getByRole('option', { name: new RegExp(COURSE_TITLE) }).click();
  await expect(page.getByText(E2E_EMAILS.learner).first()).toBeVisible();

  // 列表展示课程级总进度列（进度条），且「状态 / 最近活动」合并为单列。
  await expect(
    page.getByRole('columnheader', { name: '课程进度' })
  ).toBeVisible();
  await expect(page.getByRole('progressbar').first()).toBeVisible();
  await expect(
    page.getByRole('columnheader', { name: '状态 / 最近活动' })
  ).toBeVisible();
  // 「最近活动」独立列已并入「状态 / 最近活动」（exact 避免子串匹配到合并列）。
  await expect(
    page.getByRole('columnheader', { name: '最近活动', exact: true })
  ).toHaveCount(0);

  await page.getByRole('button', { name: '查看详情' }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: '观看进度明细' });
  await expect(dialog).toBeVisible();

  // 默认 pageSize=20：三节全部可见，章节标题只在组首行出现一次。
  await expect(dialog.getByText(LESSON_1_TITLE, { exact: true })).toBeVisible();
  await expect(dialog.getByText('50 秒 / 50%', { exact: true })).toBeVisible();
  await expect(dialog.getByText(LESSON_2_TITLE, { exact: true })).toBeVisible();
  await expect(dialog.getByText('150 秒 / 75%', { exact: true })).toBeVisible();
  await expect(
    dialog.getByText('已完成', { exact: true }).first()
  ).toBeVisible();
  await expect(dialog.getByText(LESSON_3_TITLE, { exact: true })).toBeVisible();
  await expect(
    dialog.getByText('未观看', { exact: true }).first()
  ).toBeVisible();
  await expect(dialog.getByText(CHAPTER_1_TITLE, { exact: true })).toHaveCount(
    1
  );
  await expect(dialog.getByText(CHAPTER_2_TITLE, { exact: true })).toHaveCount(
    1
  );

  // pageSize=2：跨页章节分组。
  await dialog.getByRole('combobox', { name: '每页条数' }).click();
  await page.getByRole('option', { name: '2 / 页' }).click();

  await expect(dialog.getByText(LESSON_1_TITLE, { exact: true })).toBeVisible();
  await expect(dialog.getByText(LESSON_2_TITLE, { exact: true })).toBeVisible();
  await expect(dialog.getByText(LESSON_3_TITLE, { exact: true })).toHaveCount(
    0
  );
  await expect(dialog.getByText(CHAPTER_1_TITLE, { exact: true })).toHaveCount(
    1
  );
  await expect(dialog.getByText(CHAPTER_2_TITLE, { exact: true })).toHaveCount(
    0
  );

  await dialog.getByRole('button', { name: '下一页' }).click();
  await expect(dialog.getByText(LESSON_1_TITLE, { exact: true })).toHaveCount(
    0
  );
  await expect(dialog.getByText(LESSON_3_TITLE, { exact: true })).toBeVisible();
  await expect(
    dialog.getByText('未观看', { exact: true }).first()
  ).toBeVisible();
  await expect(dialog.getByText(CHAPTER_1_TITLE, { exact: true })).toHaveCount(
    0
  );
  await expect(dialog.getByText(CHAPTER_2_TITLE, { exact: true })).toHaveCount(
    1
  );
});

test('权限边界：教师只能读取自己绑定的课程，无访问事实学员返回 404', async ({
  page,
}) => {
  await signIn(page, E2E_EMAILS.teacher, E2E_PASSWORD, /\/admin/);

  const boundResponse = await page.request.get(
    `/api/admin/learner-progress/${learnerId}?courseId=${courseId}&page=1&pageSize=20`
  );
  expect(boundResponse.status()).toBe(200);
  const boundBody = (await boundResponse.json()) as {
    data: {
      items: Array<{
        title: string;
        completed: boolean;
        watchPercent: number | null;
        lastActivityAt: string | null;
        chapterTitle: string;
      }>;
      total: number;
    };
  };
  expect(boundBody.data.total).toBe(3);
  expect(boundBody.data.items).toHaveLength(3);
  const byTitle = new Map(
    boundBody.data.items.map((item) => [item.title, item])
  );
  expect(byTitle.get(LESSON_1_TITLE)?.watchPercent).toBe(50);
  expect(byTitle.get(LESSON_2_TITLE)?.watchPercent).toBe(75);
  expect(byTitle.get(LESSON_2_TITLE)?.completed).toBe(true);
  expect(byTitle.get(LESSON_3_TITLE)?.watchPercent).toBe(0);
  expect(byTitle.get(LESSON_3_TITLE)?.lastActivityAt).toBeNull();
  expect(boundBody.data.items.map((item) => item.chapterTitle)).toEqual([
    CHAPTER_1_TITLE,
    CHAPTER_1_TITLE,
    CHAPTER_2_TITLE,
  ]);

  const unboundResponse = await page.request.get(
    `/api/admin/learner-progress/${learnerId}?courseId=${teacherOnlyCourseId}`
  );
  expect(unboundResponse.status()).toBe(403);

  const unrelatedResponse = await page.request.get(
    `/api/admin/learner-progress/${teacherUserId}?courseId=${courseId}`
  );
  expect(unrelatedResponse.status()).toBe(404);
});

test('历史学员后台仍可见并可看详情；未登录访问明细接口返回 401', async ({
  page,
  request,
}) => {
  await adminLogin(page);

  // 撤销 learner 的课程资格，使其变为历史学员（accessState=historical）。
  const grantsResponse = await page.request.get(
    `/api/admin/courses/${courseId}/access-grants?page=1&pageSize=100`
  );
  expect(grantsResponse.status()).toBe(200);
  const grantsBody = (await grantsResponse.json()) as {
    data: {
      items: Array<{ id: string; userId: string; revokedAt: string | null }>;
    };
  };
  const activeGrant = grantsBody.data.items.find(
    (grant) => grant.userId === learnerId && grant.revokedAt === null
  );
  expect(activeGrant).toBeTruthy();
  const origin = new URL(page.url()).origin;
  const revokeResponse = await page.request.post(
    `/api/admin/access-grants/${activeGrant!.id}/revoke`,
    {
      headers: { origin },
      data: { reason: 'E2E 历史学员测试', currentPassword: E2E_PASSWORD },
    }
  );
  expect(revokeResponse.status()).toBe(200);

  // 后台列表仍显示该学员，访问状态为「仅历史」。
  await page.goto('/admin/learner-progress');
  await page.getByRole('combobox', { name: '课程筛选' }).click();
  await page.getByRole('option', { name: new RegExp(COURSE_TITLE) }).click();
  await expect(page.getByText(E2E_EMAILS.learner).first()).toBeVisible();
  await expect(page.getByText('仅历史', { exact: true }).first()).toBeVisible();

  // 历史学员详情仍可打开，进度数据保留。
  await page.getByRole('button', { name: '查看详情' }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: '观看进度明细' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(LESSON_1_TITLE, { exact: true })).toBeVisible();
  await expect(dialog.getByText('50 秒 / 50%', { exact: true })).toBeVisible();

  // 未登录（独立 request context，无会话 cookie）访问明细接口返回 401。
  const unauthenticatedResponse = await request.get(
    `/api/admin/learner-progress/${learnerId}?courseId=${courseId}&page=1&pageSize=20`
  );
  expect(unauthenticatedResponse.status()).toBe(401);
});
