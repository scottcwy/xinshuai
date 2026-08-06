import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('public site consumes published CMS content without static business fallbacks', async () => {
  const [
    client,
    landing,
    navigation,
    company,
    faq,
    conversion,
    portfolio,
    portfolioRoute,
    team,
    teamRoute,
    about,
    contact,
    ecosystem,
  ] = await Promise.all([
    read('src/lib/staraigc-public-content.ts'),
    read('src/blocks/staraigc/landing.tsx'),
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/blocks/staraigc/company-sections.tsx'),
    read('src/blocks/staraigc/faq.tsx'),
    read('src/blocks/staraigc/conversion.tsx'),
    read('src/blocks/staraigc/portfolio-page.tsx'),
    read('src/routes/portfolio/$id.tsx'),
    read('src/blocks/staraigc/team-page.tsx'),
    read('src/routes/team/$id.tsx'),
    read('src/blocks/staraigc/about-page.tsx'),
    read('src/blocks/staraigc/contact-page.tsx'),
    read('src/blocks/staraigc/ecosystem-marquee.tsx'),
  ]);

  for (const endpoint of [
    '/api/public/home-content',
    '/api/public/site-config',
    '/api/public/portfolio',
    '/api/public/team',
    '/api/public/brands',
    '/api/public/social-accounts',
  ]) {
    assert.match(client, new RegExp(endpoint.replaceAll('/', '\\/')));
  }
  assert.match(client, /fetchAllPages/);
  assert.match(client, /apiGet/);

  assert.match(landing, /usePublicHomeContent/);
  assert.match(navigation, /usePublicSiteConfig/);
  assert.match(company, /usePublicPortfolio/);
  assert.match(faq, /HomeContentFaq/);
  assert.match(conversion, /usePublicSocialAccounts/);
  assert.match(portfolio, /usePublicPortfolio/);
  assert.match(portfolioRoute, /PublicPortfolioDetailPage/);
  assert.match(team, /usePublicTeam/);
  assert.match(teamRoute, /PublicTeamDetailPage/);
  assert.match(about, /usePublicTeam/);
  assert.match(contact, /usePublicSiteConfig/);
  assert.match(contact, /siteConfig\.isError/);
  assert.match(ecosystem, /usePublicBrands/);

  assert.doesNotMatch(company, /\bportfolioCases\b/);
  assert.doesNotMatch(portfolio, /\bportfolioCases\b|\bgetPortfolioCase\b/);
  assert.doesNotMatch(portfolioRoute, /\bgetPortfolioCase\b/);
  assert.doesNotMatch(team, /\bteamMembers\b|\bgetTeamMember\b/);
  assert.doesNotMatch(teamRoute, /\bgetTeamMember\b/);
  assert.doesNotMatch(about, /\bteamMembers\b/);
  assert.doesNotMatch(contact, /\bsiteContent\b/);
});

test('public footer mounts the configured ICP registration link', async () => {
  const conversion = await read('src/blocks/staraigc/conversion.tsx');

  assert.match(conversion, /site\.icpNumber/);
  assert.match(conversion, /site\.icpUrl/);
  assert.match(conversion, /href=\{site\.icpUrl\}/);
});
