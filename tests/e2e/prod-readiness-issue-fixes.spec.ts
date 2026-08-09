import { expect, test } from '@playwright/test';

import {
  E2E_EMAILS,
  E2E_PASSWORD,
  signIn,
  uniqueSuffix,
} from './-flow-helpers';

/**
 * E2E coverage for docs/specs/production-readiness-issue-fixes-v1.md:
 * - P1: PATCH partial update must keep omitted fields (isActive/media/sections)
 * - P4: overview quality gate (pure-digit placeholder rejected) + em dash fallback
 * - P3: detail page renders no video section when hasVideo=false
 * - P5: sitemap lists /portfolio and active case detail URLs
 * - P7: site-content publish + public read path works for schemaVersion=1
 *
 * Runs against the isolated Playwright sqlite server (e2e admin fixture).
 * Admin API calls use page.request so they share the signed-in cookies; write
 * calls carry the same-origin Origin header to satisfy requireSafeMutationOrigin.
 */
test.describe.serial('prod readiness issue fixes', () => {
  test('P1/P4/P3/P5/P7: portfolio admin PATCH semantics, quality gate, public fallbacks, sitemap, and site-content publish', async ({
    page,
  }) => {
    await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin(?:$|\/)/);

    const origin = 'http://127.0.0.1:4173';
    const sameOrigin = { Origin: origin };
    const suffix = uniqueSuffix();
    const title = `E2E 案例 ${suffix}`;
    const overview = 'E2E 真实概述：这是一段用于验证的完整概述文本。';

    // ── create an active case with empty client/lead and no assets ──
    const createResponse = await page.request.post('/api/admin/portfolio/', {
      headers: sameOrigin,
      data: {
        category: '商业影像',
        classification: 'E2E 分类',
        title,
        client: '',
        completedMonth: '2026-08',
        lead: '',
        coverImageAssetId: null,
        videoAssetId: null,
        overview,
        sections: [],
        sortOrder: 0,
        isActive: true,
      },
    });
    expect(createResponse.status()).toBe(201);
    const created = (await createResponse.json()).data as {
      id: string;
      isActive: boolean;
      coverImageAssetId: string | null;
      videoAssetId: string | null;
      overview: string;
    };
    const caseId = created.id;
    expect(created.isActive).toBe(true);

    // ── P1: edit-save payload (all content fields, no isActive) keeps isActive ──
    const editResponse = await page.request.patch(
      `/api/admin/portfolio/${caseId}`,
      {
        headers: sameOrigin,
        data: {
          category: '商业影像',
          classification: 'E2E 分类',
          title: `${title} 已编辑`,
          client: '',
          completedMonth: '2026-08',
          lead: '',
          coverImageAssetId: null,
          videoAssetId: null,
          overview,
          sections: [],
          sortOrder: 0,
        },
      }
    );
    expect(editResponse.status()).toBe(200);
    const edited = (await editResponse.json()).data as {
      isActive: boolean;
      overview: string;
      sections: unknown[];
    };
    expect(edited.isActive).toBe(true);
    expect(edited.overview).toBe(overview);

    // ── P1: toggle-active payload (only isActive) keeps assets/sections/overview ──
    const toggleResponse = await page.request.patch(
      `/api/admin/portfolio/${caseId}`,
      { headers: sameOrigin, data: { isActive: false } }
    );
    expect(toggleResponse.status()).toBe(200);
    const toggled = (await toggleResponse.json()).data as {
      isActive: boolean;
      coverImageAssetId: string | null;
      videoAssetId: string | null;
      overview: string;
      sections: unknown[];
    };
    expect(toggled.isActive).toBe(false);
    expect(toggled.coverImageAssetId).toBeNull();
    expect(toggled.videoAssetId).toBeNull();
    expect(toggled.overview).toBe(overview);

    // re-activate so the case is public for the remaining checks
    const reactivate = await page.request.patch(
      `/api/admin/portfolio/${caseId}`,
      { headers: sameOrigin, data: { isActive: true } }
    );
    expect(reactivate.status()).toBe(200);

    // ── P4: quality gate rejects pure-digit placeholder overview ──
    const placeholder = await page.request.patch(
      `/api/admin/portfolio/${caseId}`,
      { headers: sameOrigin, data: { overview: '11111111' } }
    );
    expect(placeholder.status()).toBe(400);
    expect((await placeholder.json()).code).toBe('PORTFOLIO_INVALID');

    // ── P4 frontend: public detail meta shows em dash for empty client/lead ──
    await page.goto(`/portfolio/${caseId}`);
    await expect(
      page.getByRole('heading', { name: `${title} 已编辑` })
    ).toBeVisible();
    const meta = page.locator('.staraigc-meta');
    await expect(meta).toContainText('客户');
    await expect(meta).toContainText('—');

    // ── P3: hasVideo=false renders no video section ──
    await expect(page.getByRole('heading', { name: '案例视频' })).toHaveCount(
      0
    );

    // ── P5: sitemap contains /portfolio and this case detail ──
    const sitemap = await page.request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    expect(xml).toContain(`<loc>${origin}/portfolio</loc>`);
    expect(xml).toContain(`<loc>${origin}/portfolio/${caseId}</loc>`);

    // ── P7: site-content publish + public read for schemaVersion=1 ──
    for (const key of ['site-config', 'home-content'] as const) {
      const adminGet = await page.request.get(`/api/admin/site-content/${key}`);
      expect(adminGet.status()).toBe(200);
      const document = (await adminGet.json()).data as {
        schemaVersion: number;
        version: number;
      };
      expect(document.schemaVersion).toBe(1);

      const publish = await page.request.post(
        `/api/admin/site-content/${key}/publish`,
        { headers: sameOrigin, data: { version: document.version } }
      );
      expect(publish.status()).toBe(200);

      const publicGet = await page.request.get(`/api/public/${key}`);
      expect(publicGet.status()).toBe(200);
      const published = (await publicGet.json()).data as {
        schemaVersion: number;
        version: number;
      };
      expect(published.schemaVersion).toBe(1);
      expect(published.version).toBe(document.version + 1);
    }
  });
});
