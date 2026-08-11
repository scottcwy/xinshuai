/**
 * 作业媒体生命周期 E2E（assignment-media-lifecycle-fix-v1）：
 *
 *   admin: 建课（restricted）→ 建作业
 *   批次1：一次上传两张图片自动成行 → 托盘删除一张 → 对行内最后一张“从正文移除”
 *          （整行删除，不残留幽灵 assetImage，P1-1）
 *   批次2：一次上传两张自动成行 → 取消并排 → 托盘删除指定一张（DELETE 200 +
 *          节点移除 + 校验被删的是指定 assetId）→ 块级“从正文移除”
 *
 * 托盘行用 data-upload-name 精确定位，避免批次间残留行干扰 first()。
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
const COURSE_TITLE = `E2E 媒体生命周期课程 ${RUN}`;
const CHAPTER_TITLE = `E2E 章节 ${RUN}`;
const LESSON_TITLE = `E2E 小节 ${RUN}`;
const ASSIGNMENT_NAME = `E2E 媒体生命周期作业 ${RUN}`;
const EDITOR_TEXT = '作业要求：媒体生命周期 E2E';
const IMAGE_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

let courseId: string;

async function adminLogin(page: Page): Promise<void> {
  await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin/);
}

/** Upload N images through the toolbar picker and wait for the uploads. */
async function uploadImages(
  page: Page,
  names: string[],
  draftResponsePromise?: Promise<unknown>
): Promise<void> {
  const uploadUrls: string[] = [];
  const collector = (res: Awaited<ReturnType<Page['waitForResponse']>>) => {
    if (
      res.request().method() === 'POST' &&
      res.url().includes('/api/admin/courses/') &&
      res.url().endsWith('/media') &&
      res.status() === 201
    ) {
      uploadUrls.push(res.url());
    }
  };
  page.on('response', collector);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传图片' }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(
    names.map((name) => ({
      name,
      mimeType: 'image/png',
      buffer: IMAGE_BUFFER,
    }))
  );
  if (draftResponsePromise) await draftResponsePromise;
  await expect
    .poll(() => uploadUrls.length, { timeout: 20_000 })
    .toBe(names.length);
}

test('管理端：自动成行 → 行内最后一张整行删除 → 取消并排 → 真删指定图', async ({
  page,
}) => {
  await adminLogin(page);

  // ── 1. Create a restricted course with one chapter + lesson ────────────
  await page.goto('/admin/courses');
  await page.getByRole('button', { name: '创建课程' }).click();
  const createDialog = page.getByRole('dialog');
  await createDialog.locator('#title').fill(COURSE_TITLE);
  await createDialog.locator('#category').fill('E2E 分类');
  await createDialog.locator('#excerpt').fill('E2E 简介');
  await createDialog.locator('#contentHtml').fill('<p>正文</p>');
  await createDialog.locator('#accessPolicy').click();
  await page.getByRole('option', { name: '受限' }).click();
  await createDialog.getByRole('button', { name: '保存草稿' }).click();
  await expect(
    page.getByRole('link', { name: COURSE_TITLE }).first()
  ).toBeVisible();

  await page.getByRole('link', { name: COURSE_TITLE }).first().click();
  await expect(page).toHaveURL(/\/admin\/courses\/[^/]+$/);
  courseId = new URL(page.url()).pathname.split('/').pop()!;
  expect(courseId).toBeTruthy();

  await page.getByRole('button', { name: '新增章节' }).click();
  const chapterDialog = page.getByRole('dialog');
  await chapterDialog.locator('#title').fill(CHAPTER_TITLE);
  await chapterDialog.getByRole('button', { name: '保存章节' }).click();
  await expect(chapterDialog).toBeHidden();

  await page.getByRole('button', { name: '新增小节' }).click();
  const lessonDialog = page.getByRole('dialog');
  await lessonDialog.locator('#title').fill(LESSON_TITLE);
  await lessonDialog.getByRole('button', { name: '保存小节' }).click();
  await expect(lessonDialog).toBeHidden();

  // ── 2. Create the assignment ────────────────────────────────────────────
  await page.goto(`/admin/courses/${courseId}/assignments`);
  await page.getByRole('link', { name: '新建作业' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/courses/${courseId}/assignments/new$`)
  );
  await page.locator('#assignment-name').fill(ASSIGNMENT_NAME);
  await fillEditor(page, EDITOR_TEXT, { index: 0 });

  const draftResponsePromise = page.waitForResponse(
    (res) =>
      res.request().method() === 'POST' &&
      res.url().includes('/api/admin/courses/') &&
      res.url().endsWith('/assignments') &&
      res.status() === 201
  );

  // ── 批次 1：自动成行 → 删一张 → 行内最后一张整行删除（P1-1） ─────────────
  const aName = `a-${RUN}.png`;
  const bName = `b-${RUN}.png`;
  await uploadImages(page, [aName, bName], draftResponsePromise);
  await expect(page.locator('[data-asset-row="image"]')).toBeVisible();
  await expect(
    page.locator('[data-asset-row="image"] [data-asset-type="image"]')
  ).toHaveCount(2);

  // 托盘真删 a（按 data-upload-name 精确定位）
  const deletedA = await (async () => {
    const responsePromise = page.waitForResponse(
      (res) =>
        res.request().method() === 'DELETE' &&
        res.url().includes('/api/admin/courses/') &&
        res.url().includes('/media/') &&
        res.status() === 200
    );
    await page
      .locator(`[data-upload-name="${aName}"]`)
      .getByRole('button', { name: '移除', exact: true })
      .click();
    const response = await responsePromise;
    return new URL(response.url()).pathname.split('/').pop() || '';
  })();
  expect(deletedA).toBeTruthy();
  await expect(
    page.locator('[data-asset-row="image"] [data-asset-type="image"]')
  ).toHaveCount(1);
  const remainingBatch1 = await page
    .locator('[data-asset-row="image"] [data-asset-type="image"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-asset-id')));
  expect(remainingBatch1).not.toContain(deletedA);

  // 行内最后一张 → 从正文移除应删除整行，不残留幽灵 assetImage
  await page.getByRole('button', { name: '从正文移除' }).click();
  await expect(page.locator('[data-asset-row="image"]')).toHaveCount(0);
  await expect(page.locator('[data-asset-type="image"]')).toHaveCount(0);
  await expect(page.locator('[contenteditable="true"]').first()).toContainText(
    EDITOR_TEXT
  );

  // ── 批次 2：自动成行 → 取消并排 → 真删指定图 → 块级移除 ─────────────────
  const cName = `c-${RUN}.png`;
  const dName = `d-${RUN}.png`;
  await uploadImages(page, [cName, dName]);
  await expect(page.locator('[data-asset-row="image"]')).toBeVisible();
  await expect(
    page.locator('[data-asset-row="image"] [data-asset-type="image"]')
  ).toHaveCount(2);

  await page.getByRole('button', { name: '取消并排' }).click();
  await expect(page.locator('[data-asset-row="image"]')).toHaveCount(0);
  await expect(page.locator('[data-asset-type="image"]')).toHaveCount(2);

  // 真删 c（按文件名定位），校验剩余的是 d
  const deletedC = await (async () => {
    const responsePromise = page.waitForResponse(
      (res) =>
        res.request().method() === 'DELETE' &&
        res.url().includes('/api/admin/courses/') &&
        res.url().includes('/media/') &&
        res.status() === 200
    );
    await page
      .locator(`[data-upload-name="${cName}"]`)
      .getByRole('button', { name: '移除', exact: true })
      .click();
    const response = await responsePromise;
    return new URL(response.url()).pathname.split('/').pop() || '';
  })();
  expect(deletedC).toBeTruthy();
  await expect(page.locator('[data-asset-type="image"]')).toHaveCount(1);
  const remainingBatch2 = await page
    .locator('[data-asset-type="image"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-asset-id')));
  expect(remainingBatch2).not.toContain(deletedC);

  await page.getByRole('button', { name: '从正文移除' }).click();
  await expect(page.locator('[data-asset-type="image"]')).toHaveCount(0);
  await expect(page.locator('[contenteditable="true"]').first()).toContainText(
    EDITOR_TEXT
  );
});
