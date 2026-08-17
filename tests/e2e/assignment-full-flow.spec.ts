/**
 * Full assignment workflow E2E against the local sqlite fixture:
 *
 *   admin:   create course (restricted) → chapter → lesson → bind teacher →
 *            create assignment → bind lesson → publish assignment → publish
 *            course → grant learner access
 *   learner: open course → open assignment → submit content
 *   teacher: grading queue → review submission
 *   learner: sees grade + feedback in submission history
 *
 * The course must be restricted because assignment-bearing free courses are
 * rejected at publish time (FREE_COURSE_REVIEW_FORBIDDEN). Tests in this file
 * are serial and share one course/assignment per worker.
 */
import { expect, test, type Page } from '@playwright/test';

import {
  E2E_EMAILS,
  E2E_PASSWORD,
  fillEditor,
  signIn,
  uniqueSuffix,
} from './-flow-helpers';

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const RUN = uniqueSuffix();
const COURSE_TITLE = `E2E 全链路课程 ${RUN}`;
const CHAPTER_TITLE = `E2E 章节 ${RUN}`;
const LESSON_TITLE = `E2E 小节 ${RUN}`;
const ASSIGNMENT_NAME = `E2E 作业 ${RUN}`;
const ASSIGNMENT_IMAGE_NAME = `assignment-${RUN}.png`;
const SUBMISSION_TEXT = `这是我的作业提交 ${RUN}`;
const SUBMISSION_IMAGE_NAME = `submission-${RUN}.png`;
const SUBMISSION_IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const REVIEW_FEEDBACK = `批改意见 ${RUN}`;
const GRADE = '92';

let courseId: string;
let learnerId: string;
let assignmentId: string;
let courseVersionId: string;
let lessonId: string;

async function adminLogin(page: Page): Promise<void> {
  await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin/);
}

test('admin 建课→建作业→发布→列表/编辑', async ({ page }) => {
  await adminLogin(page);

  // ── 1. Create the course (restricted) ──────────────────────────────────
  await page.goto('/admin/courses');
  await page.getByRole('button', { name: '创建课程' }).click();
  const createDialog = page.getByRole('dialog');
  await createDialog.locator('#title').fill(COURSE_TITLE);
  await createDialog.locator('#category').fill('E2E 分类');
  await createDialog.locator('#excerpt').fill('E2E 全链路课程简介');
  await createDialog.locator('#contentHtml').fill('<p>课程正文</p>');
  // Restricted access policy is required for assignment courses.
  await createDialog.locator('#accessPolicy').click();
  await page.getByRole('option', { name: '受限' }).click();
  await createDialog.getByRole('button', { name: '保存草稿' }).click();
  await expect(
    page.getByRole('link', { name: COURSE_TITLE }).first()
  ).toBeVisible();

  // ── 2. Open course detail, add chapter + lesson ────────────────────────
  await page.getByRole('link', { name: COURSE_TITLE }).first().click();
  await expect(page).toHaveURL(/\/admin\/courses\/[^/]+$/);
  courseId = new URL(page.url()).pathname.split('/').pop()!;
  expect(courseId).toBeTruthy();

  await page.getByRole('button', { name: '新增章节' }).click();
  const chapterDialog = page.getByRole('dialog');
  await chapterDialog.locator('#title').fill(CHAPTER_TITLE);
  await chapterDialog.getByRole('button', { name: '保存章节' }).click();
  // Saving closes the dialog automatically and the chapter appears in the
  // tree without any manual dismissal.
  await expect(chapterDialog).toBeHidden();
  await expect(page.getByText(CHAPTER_TITLE).first()).toBeVisible();

  await page.getByRole('button', { name: '新增小节' }).click();
  const lessonDialog = page.getByRole('dialog');
  await lessonDialog.locator('#title').fill(LESSON_TITLE);
  await lessonDialog.getByRole('button', { name: '保存小节' }).click();
  await expect(lessonDialog).toBeHidden();
  // The chapter-lessons query is invalidated on create, so the new lesson
  // shows up in the chapter tree without a reload.
  await expect(page.getByText(LESSON_TITLE).first()).toBeVisible();

  // ── 3. Bind the teacher so the course can be published ─────────────────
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

  // ── 4. Create the assignment ───────────────────────────────────────────
  await page.goto(`/admin/courses/${courseId}/assignments`);
  await expect(page).toHaveURL(
    new RegExp(`/admin/courses/${courseId}/assignments$`)
  );
  // The list page renders the list only — no assignment form fields.
  await expect(page.locator('#assignment-name')).toHaveCount(0);
  await page.getByRole('link', { name: '新建作业' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/courses/${courseId}/assignments/new$`)
  );
  // The form page renders the form only — the assignment list stays hidden.
  await expect(page.getByText('作业列表', { exact: true })).toHaveCount(0);
  for (const label of ['上传图片', '上传视频', '上传附件']) {
    await expect(page.getByRole('button', { name: label })).toBeVisible();
  }
  await page.locator('#assignment-name').fill(ASSIGNMENT_NAME);
  await fillEditor(page, '作业要求：完成 E2E 全链路提交', { index: 0 });

  // Media input on the create page first creates a real draft, then uploads
  // against that returned assignment id. The editor shows the local preview
  // before the version is saved.
  const fileChooserPromise = page.waitForEvent('filechooser');
  const draftResponsePromise = page.waitForResponse(
    (res) =>
      res.request().method() === 'POST' &&
      res.url().includes('/api/admin/courses/') &&
      res.url().endsWith('/assignments') &&
      res.status() === 201
  );
  const uploadResponsePromise = page.waitForResponse(
    (res) =>
      res.request().method() === 'POST' &&
      res.url().includes('/api/admin/courses/') &&
      res.url().endsWith('/media') &&
      res.status() === 201
  );
  await page.getByRole('button', { name: '上传图片' }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: ASSIGNMENT_IMAGE_NAME,
    mimeType: 'image/png',
    buffer: SUBMISSION_IMAGE,
  });
  await draftResponsePromise;
  const uploadResponse = await uploadResponsePromise;
  expect(new URL(uploadResponse.url()).pathname).toMatch(
    /\/assignments\/[^/]+\/media$/
  );
  await expect(
    page.locator('[data-asset-type="image"] img').first()
  ).toBeVisible();
  for (const label of ['上传图片', '上传视频', '上传附件']) {
    await expect(page.getByRole('button', { name: label })).toBeVisible();
  }

  const saveResponsePromise = page.waitForResponse(
    (res) =>
      res.request().method() === 'PATCH' &&
      res.url().includes('/api/admin/assignments/') &&
      res.status() === 200
  );
  await page.getByRole('button', { name: '保存并进入编辑' }).click();
  await saveResponsePromise;
  // A successful save auto-navigates to the real assignment edit page.
  await expect(page).toHaveURL(
    new RegExp(`/admin/courses/${courseId}/assignments/[^/]+/edit$`),
    { timeout: 10_000 }
  );
  const createdPath = new URL(page.url()).pathname.split('/');
  assignmentId = createdPath[createdPath.length - 2] || '';
  expect(assignmentId).toBeTruthy();
  await expect(
    page.locator('[data-asset-type="image"] img').first()
  ).toBeVisible();

  // Binding is managed from the course assignment list, so return there
  // after verifying the create-to-edit transition.
  await page.goto(`/admin/courses/${courseId}/assignments`);
  await expect(page).toHaveURL(
    new RegExp(`/admin/courses/${courseId}/assignments$`)
  );
  await expect(page.getByText('作业列表', { exact: true })).toBeVisible();
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();

  // ── 5. Bind lesson + publish the assignment ────────────────────────────
  await page.getByRole('button', { name: '绑定小节' }).click();
  const bindDialog = page.getByRole('dialog');
  await expect(bindDialog.getByText(LESSON_TITLE).first()).toBeVisible();
  await bindDialog.getByRole('button', { name: '绑定', exact: true }).click();
  // A successful bind closes the dialog and shows the toast.
  await expect(bindDialog).toBeHidden();

  const assignmentRow = page
    .getByText(ASSIGNMENT_NAME)
    .locator('xpath=ancestor::div[contains(@class,"rounded-md border p-4")]');
  // Publish from the edit page: it renders only the form (no list) and a
  // successful publish auto-navigates back to the list.
  await assignmentRow.getByRole('link', { name: '编辑' }).click();
  await expect(page).toHaveURL(/\/assignments\/[^/]+\/edit$/);
  await expect(page.getByText('作业列表', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '发布当前版本' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/courses/${courseId}/assignments$`),
    { timeout: 10_000 }
  );
  await expect(assignmentRow.getByText('已发布')).toBeVisible();

  // Version history keeps working after the list/form route split.
  await assignmentRow.getByRole('button', { name: '版本历史' }).click();
  const versionsDialog = page.getByRole('dialog');
  await expect(versionsDialog.getByText('V1').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(versionsDialog).toBeHidden();

  // ── 6. Publish the course, then grant the learner access ───────────────
  await page.goto(`/admin/courses/${courseId}`);
  await page.getByRole('button', { name: '发布课程' }).click();
  await expect(page.getByText('课程已发布').first()).toBeVisible();

  // Resolve the learner id through the real admin users API.
  const usersResponse = await page.request.get(
    `/api/admin/users?page=1&pageSize=20&search=${encodeURIComponent(E2E_EMAILS.learner)}`
  );
  expect(usersResponse.status()).toBe(200);
  const usersBody = (await usersResponse.json()) as {
    data: { items: Array<{ id: string; email: string }> };
  };
  learnerId = usersBody.data.items.find(
    (item) => item.email === E2E_EMAILS.learner
  )!.id;
  expect(learnerId).toBeTruthy();

  await page.goto('/admin/course-access');
  await page.locator('#course-access-course').click();
  await page.getByRole('option', { name: new RegExp(COURSE_TITLE) }).click();
  await page.getByRole('button', { name: '人工赠送资格' }).click();
  const grantDialog = page.getByRole('dialog');
  // The grant dialog now requires searching and selecting an existing user.
  await grantDialog
    .locator('#course-access-user-search')
    .fill(E2E_EMAILS.learner);
  await grantDialog.locator('#course-access-user-select').click();
  // Radix Select renders options in a body-level portal, not inside the dialog.
  const learnerOption = page.getByRole('option', {
    name: new RegExp(E2E_EMAILS.learner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  });
  await expect(learnerOption).toBeVisible({ timeout: 10_000 });
  await learnerOption.click();
  await grantDialog.locator('#days').fill('30');
  await grantDialog.locator('#reason').fill('E2E 全链路测试');
  await grantDialog.getByRole('button', { name: '创建资格' }).click();
  await expect(page.getByText('课程访问资格已创建').first()).toBeVisible();

  // 赠送流水表格展示被赠送用户名与邮箱（接收人身份回归覆盖）
  await expect(page.getByText('E2E Learner').first()).toBeVisible();
  await expect(page.getByText(E2E_EMAILS.learner).first()).toBeVisible();
  // 撤销入口存在；弹窗需要当前密码，这里只验证入口不提交撤销
  await expect(
    page.getByRole('button', { name: '撤销当前课程访问资格' }).first()
  ).toBeVisible();
});

test('learner 访问课程→打开作业→提交内容', async ({ page }) => {
  expect(courseId).toBeTruthy();
  await signIn(page, E2E_EMAILS.learner, E2E_PASSWORD, /\/learn/);

  const courseCard = page.locator('article').filter({ hasText: COURSE_TITLE });
  await courseCard.getByRole('link', { name: '进入课程' }).click();
  await expect(page).toHaveURL(new RegExp(`/learn/courses/${courseId}`));
  const courseUrl = new URL(page.url());
  courseVersionId = courseUrl.searchParams.get('courseVersionId') || '';
  expect(courseVersionId).toBeTruthy();

  // 课程目录不渲染排序序号（fix(learner): 课程目录不显示排序序号）：
  // 课时标题原样展示，无 "1. " 前缀；章节无 "章节 01" 编号。
  const outlineNav = page.getByRole('navigation', { name: '课程目录' });
  await expect(outlineNav).toBeVisible();
  await expect(
    outlineNav.getByText(LESSON_TITLE, { exact: true }).first()
  ).toBeVisible();
  await expect(
    page.getByText(
      new RegExp(
        `^\\d+\\. ${LESSON_TITLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`
      )
    )
  ).toHaveCount(0);
  await expect(page.getByText(/^章节 \d{2}$/)).toHaveCount(0);

  const courseAssignmentLink = page
    .getByRole('link', { name: new RegExp(ASSIGNMENT_NAME) })
    .first();
  await expect(courseAssignmentLink).toBeVisible();
  const assignmentHref = await courseAssignmentLink.getAttribute('href');
  expect(assignmentHref).toBeTruthy();
  const assignmentUrl = new URL(assignmentHref!, page.url());
  assignmentId = assignmentUrl.pathname.split('/').pop() || '';
  lessonId = assignmentUrl.searchParams.get('lessonId') || '';
  expect(assignmentId).toBeTruthy();
  expect(lessonId).toBeTruthy();
  expect(assignmentUrl.searchParams.get('courseVersionId')).toBe(
    courseVersionId
  );

  await courseAssignmentLink.click();
  await expect(page).toHaveURL(
    new RegExp(
      `/learn/assignments/${assignmentId}\\?courseVersionId=${courseVersionId}&lessonId=${lessonId}`
    )
  );
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/learn/courses/${courseId}`));

  // The lesson row embeds the assignment workspace (assignment submit lives
  // on the lesson page; the standalone page is a mirror).
  await page.getByRole('link', { name: LESSON_TITLE }).first().click();
  await expect(page).toHaveURL(
    new RegExp(
      `/learn/courses/${courseId}/lessons/${lessonId}\\?courseVersionId=${courseVersionId}`
    )
  );
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();

  await page.getByRole('link', { name: '在独立页打开作业' }).click();
  await expect(page).toHaveURL(
    new RegExp(
      `/learn/assignments/${assignmentId}\\?courseVersionId=${courseVersionId}&lessonId=${lessonId}`
    )
  );
  await page.goBack();
  await expect(page).toHaveURL(
    new RegExp(`/learn/courses/${courseId}/lessons/${lessonId}`)
  );
  await page.goForward();
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();

  const anchoredResponse = await page.request.get(
    `/api/me/assignments/${assignmentId}?courseVersionId=${encodeURIComponent(courseVersionId)}&lessonId=${encodeURIComponent(lessonId)}`
  );
  const directResponse = await page.request.get(
    `/api/me/assignments/${assignmentId}`
  );
  expect(anchoredResponse.status()).toBe(200);
  expect(directResponse.status()).toBe(200);
  const anchoredBody = (await anchoredResponse.json()) as {
    data: { courseVersionId: string; lessonId: string };
  };
  const directBody = (await directResponse.json()) as {
    data: { courseVersionId: string; lessonId: string };
  };
  expect(directBody.data.courseVersionId).toBe(
    anchoredBody.data.courseVersionId
  );
  expect(directBody.data.lessonId).toBe(anchoredBody.data.lessonId);

  await page.goto(`/learn/assignments/${assignmentId}`);
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(ASSIGNMENT_NAME).first()).toBeVisible();
  await page.goto(
    `/learn/courses/${courseId}/lessons/${lessonId}?courseVersionId=${encodeURIComponent(courseVersionId)}`
  );

  await fillEditor(page, SUBMISSION_TEXT, { index: 0 });
  const uploadResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().includes('/api/me/assignments/') &&
      response.url().endsWith('/media')
  );
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传图片' }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: SUBMISSION_IMAGE_NAME,
    mimeType: 'image/png',
    buffer: SUBMISSION_IMAGE,
  });
  const uploadResponse = await uploadResponsePromise;
  expect(uploadResponse.status()).toBe(201);
  await expect(page.getByText(SUBMISSION_IMAGE_NAME)).toBeVisible();
  await expect(page.getByText('就绪', { exact: true })).toBeVisible();
  await expect(page.locator('[data-asset-type="image"]')).toBeVisible();

  const submissionResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().includes('/api/me/assignments/') &&
      response.url().endsWith('/submissions')
  );
  await page.getByRole('button', { name: '提交作业' }).click();
  // R9：提交前二次确认弹窗
  await page.getByRole('button', { name: '确认提交' }).click();
  const submissionResponse = await submissionResponsePromise;
  const submissionResponseText = await submissionResponse.text();
  expect(
    submissionResponse.status(),
    `submission request: ${submissionResponse.request().postData()}\nsubmission response: ${submissionResponseText}`
  ).toBe(201);
  const submissionBody = JSON.parse(submissionResponseText) as {
    data: { attachments: Array<{ originalName: string }> };
  };
  expect(submissionBody.data.attachments).toHaveLength(1);
  expect(submissionBody.data.attachments[0]?.originalName).toBe(
    SUBMISSION_IMAGE_NAME
  );
  await expect(page.getByText('第 1 次提交').first()).toBeVisible();

  const submissionCard = page
    .locator('article')
    .filter({ hasText: '第 1 次提交' })
    .first();
  await submissionCard.getByRole('button').first().click();
  const historyImage = submissionCard.getByRole('img', { name: '图片' });
  await expect(historyImage).toBeVisible();
  await expect
    .poll(() =>
      historyImage.evaluate((image: HTMLImageElement) => image.naturalWidth)
    )
    .toBeGreaterThan(0);
  const learnerDownloadPromise = page.waitForEvent('download');
  await submissionCard
    .getByRole('button', { name: SUBMISSION_IMAGE_NAME })
    .click();
  const learnerDownload = await learnerDownloadPromise;
  expect(learnerDownload.suggestedFilename()).toBe(SUBMISSION_IMAGE_NAME);
});

test('teacher 评分队列→提交评审', async ({ page }) => {
  expect(courseId).toBeTruthy();
  // Teachers carry admin.access so the role home is /admin; open the
  // grading queue directly.
  await signIn(page, E2E_EMAILS.teacher, E2E_PASSWORD, /\/admin/);
  await page.goto('/admin/grading');

  const submissionItem = page.getByText(ASSIGNMENT_NAME).first();
  await expect(submissionItem).toBeVisible();
  await submissionItem.click();

  const reviewDialog = page.getByRole('dialog');
  // The review dialog shows the learner's actual submitted content.
  await expect(reviewDialog.getByText(SUBMISSION_TEXT).first()).toBeVisible();
  const adminDownloadPromise = page.waitForEvent('download');
  await reviewDialog.getByRole('button', { name: '下载附件' }).click();
  const adminDownload = await adminDownloadPromise;
  expect(adminDownload.suggestedFilename()).toBe(SUBMISSION_IMAGE_NAME);
  await reviewDialog.locator('#grade').fill(GRADE);
  await fillEditor(page, REVIEW_FEEDBACK, { index: 0 });
  await reviewDialog.getByRole('button', { name: '提交批改' }).click();
  await expect(page.getByText(GRADE).first()).toBeVisible({ timeout: 10_000 });
});

test('learner 看到评分与反馈', async ({ page }) => {
  await signIn(page, E2E_EMAILS.learner, E2E_PASSWORD, /\/learn/);
  await page
    .locator('article')
    .filter({ hasText: COURSE_TITLE })
    .getByRole('link', { name: '进入课程' })
    .click();
  await page.getByRole('link', { name: LESSON_TITLE }).first().click();
  await expect(page).toHaveURL(
    new RegExp(`/learn/courses/${courseId}/lessons/`)
  );
  // The review lives inside the collapsible submission row; expand it first.
  await page.getByText('第 1 次提交').first().click();
  await expect(page.getByText(new RegExp(`${GRADE} 分`)).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(REVIEW_FEEDBACK).first()).toBeVisible();
});
