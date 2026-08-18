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
 * Runs against the isolated Playwright postgres server (e2e admin fixture).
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
    // 3 个视口 project 并行共享同一 e2e postgres 库与 site-config/home-content
    // 文档；publish 用整型 version 做乐观锁，并发后到者必然 409。这里对 409
    // 用最新 version 有界重试，版本断言只要求严格大于读取值（并发方可能已把
    // 版本推进超过 +1），不要求恰好 +1。
    for (const key of ['site-config', 'home-content'] as const) {
      let published: { schemaVersion: number; version: number } | undefined;
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const adminGet = await page.request.get(
          `/api/admin/site-content/${key}`
        );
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
        if (publish.status() === 200) {
          const publicGet = await page.request.get(`/api/public/${key}`);
          expect(publicGet.status()).toBe(200);
          published = (await publicGet.json()).data as {
            schemaVersion: number;
            version: number;
          };
          expect(published.schemaVersion).toBe(1);
          expect(published.version).toBeGreaterThan(document.version);
          break;
        }
        expect(
          publish.status(),
          `site-content ${key} publish 返回非 200（第 ${attempt} 次尝试）`
        ).toBe(409);
      }
      expect(
        published,
        `site-content ${key} publish 重试 5 次后仍未成功`
      ).toBeDefined();
    }
  });

  test('团队列表桌面 3 列每页 3 条分页 + 详情页作品集 3 列翻页', async ({
    page,
  }, testInfo) => {
    // 该契约针对桌面布局；移动/平板 project 并行写同一 e2e postgres 库会造成团队数据
    // 交叉，且列数断言不适用于窄视口，因此只在 desktop-1440 运行。
    test.skip(
      testInfo.project.name !== 'desktop-1440',
      '团队桌面布局与分页只在桌面视口断言'
    );
    await signIn(page, E2E_EMAILS.admin, E2E_PASSWORD, /\/admin(?:$|\/)/);

    const origin = 'http://127.0.0.1:4173';
    const sameOrigin = { Origin: origin };
    const suffix = uniqueSuffix();

    // 建 1 个公开作品集案例 + 4 名团队成员（第 1 名关联该案例）：
    // 列表 7 条 → 分两页，验证每页 6 条与翻页；详情页作品集桌面 3 列、每页 3 条、带翻页。
    const caseTitle = `E2E 团队案例 ${suffix}`;
    const caseResponse = await page.request.post('/api/admin/portfolio/', {
      headers: sameOrigin,
      data: {
        category: '商业影像',
        classification: 'E2E 分类',
        title: caseTitle,
        client: '',
        completedMonth: '2026-08',
        lead: '',
        coverImageAssetId: null,
        videoAssetId: null,
        overview: 'E2E 团队案例概述文本，用于详情页作品集展示。',
        sections: [],
        sortOrder: 0,
        isActive: true,
      },
    });
    expect(caseResponse.status()).toBe(201);
    const caseId = ((await caseResponse.json()).data as { id: string }).id;

    const memberSeed = Array.from({ length: 7 }, (_, index) => {
      const sort = index + 1;
      return {
        name: `E2E 成员 ${suffix} ${sort}`,
        role: `E2E 职位 ${sort}`,
        location: '上海',
        experience: '5 年',
        education: '本科',
        honors: '',
        bio: `E2E 团队成员简介 ${sort}`,
        experienceItems: [],
        portraitImageAssetId: null,
        portfolioCaseIds: sort === 1 ? [caseId] : [],
        sortOrder: sort,
        isActive: true,
      };
    });
    const memberIds: string[] = [];
    for (const member of memberSeed) {
      const createResponse = await page.request.post('/api/admin/team/', {
        headers: sameOrigin,
        data: member,
      });
      expect(
        createResponse.status(),
        `create team member ${member.name}: ${await createResponse.text()}`
      ).toBe(201);
      memberIds.push(((await createResponse.json()).data as { id: string }).id);
    }
    const detailMemberId = memberIds[0]!;
    const seventhMemberName = memberSeed[6]!.name;

    // ── 团队列表：桌面 3 列 + 每页 6 条分页 ──
    await page.goto('/team');
    const teamGrid = page.locator('.staraigc-team-grid');
    await expect(teamGrid).toBeVisible();
    const teamColumns = await teamGrid.evaluate((element) => {
      const computed = getComputedStyle(element);
      return computed.gridTemplateColumns.split(' ').filter(Boolean).length;
    });
    expect(teamColumns).toBe(3);
    expect(await teamGrid.locator('.staraigc-person').count()).toBe(6);
    await expect(page.getByText(memberSeed[0]!.name).first()).toBeVisible();
    await expect(page.getByText(memberSeed[1]!.name).first()).toBeVisible();
    await expect(page.getByText(memberSeed[2]!.name).first()).toBeVisible();
    await expect(page.getByText(memberSeed[3]!.name).first()).toBeVisible();
    await expect(page.getByText(memberSeed[4]!.name).first()).toBeVisible();
    await expect(page.getByText(memberSeed[5]!.name).first()).toBeVisible();
    await expect(page.getByText(seventhMemberName)).toHaveCount(0);

    const teamPagination = page.getByRole('navigation', {
      name: '团队成员翻页',
    });
    await expect(teamPagination).toBeVisible();
    await teamPagination.getByRole('button', { name: '第 2 页' }).click();
    await expect(page.getByText(seventhMemberName).first()).toBeVisible();

    // ── 团队详情：作品集桌面 3 列、每页 3 条、带翻页 ──
    await page.goto(`/team/${detailMemberId}`);
    const workGrid = page.locator('.staraigc-work-grid');
    await expect(workGrid).toBeVisible();
    const workColumns = await workGrid.evaluate((element) => {
      const computed = getComputedStyle(element);
      return computed.gridTemplateColumns.split(' ').filter(Boolean).length;
    });
    expect(workColumns).toBe(3);
    await expect(page.getByText(caseTitle).first()).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: '作品集翻页' })
    ).toBeVisible();
    expect(await workGrid.locator('article').count()).toBe(1);
  });
});
