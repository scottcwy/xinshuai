import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('contact page follows the MeeAI hero and workspace topology', async () => {
  const page = await read('src/blocks/staraigc/contact-page.tsx');

  assert.match(page, /staraigc-contact-hero/);
  assert.match(page, /staraigc-contact-workspace/);
  assert.match(page, /staraigc-contact-image-card/);
  assert.match(page, /staraigc-contact-channels/);
  assert.match(page, /让我们开始/);
  assert.doesNotMatch(page, /officeLocations\.map/);
});

test('contact form persists inquiries instead of opening a mail client', async () => {
  const [form, page] = await Promise.all([
    read('src/components/staraigc/contact-form.tsx'),
    read('src/blocks/staraigc/contact-page.tsx'),
  ]);

  assert.match(form, /staraigc-contact-form__title/);
  assert.match(form, /staraigc-contact-form__fields/);
  assert.match(form, /staraigc-contact-form__submit/);
  assert.match(form, /apiPost/);
  assert.match(form, /\/api\/public\/inquiries/);
  assert.match(form, /name="website"/);
  assert.match(form, /FormData\(event\.currentTarget\)/);
  assert.match(form, /inquiryServices/);
  assert.doesNotMatch(form, /buildMailto|window\.location\.href/);
  assert.doesNotMatch(page, /buildContactMailto|siteContent\.services/);
  assert.match(form, /aria-live="polite"/);
});

test('contact styles encode measured desktop and mobile geometry', async () => {
  const styles = await read('src/styles/globals.css');

  assert.match(styles, /\.staraigc-contact-hero[\s\S]*?min-height:/);
  assert.match(styles, /\.staraigc-contact-hero h1[\s\S]*?120px/);
  assert.match(
    styles,
    /\.staraigc-contact-workspace\s*\{[^}]*align-items:\s*stretch[^}]*grid-template-columns:\s*5fr 7fr/s
  );
  assert.match(
    styles,
    /\.staraigc-contact-workspace__aside\s*\{[^}]*grid-template-rows:\s*auto 1fr/s
  );
  assert.match(styles, /\.staraigc-contact-info-card\s*\{[^}]*height:\s*100%/s);
  assert.match(
    styles,
    /\.staraigc-contact-channels[\s\S]*?repeat\(3, minmax\(0, 1fr\)\)/
  );
  assert.match(styles, /@media \(max-width:\s*767px\)[\s\S]*?60px/);
});

test('contact hero uses the original reference background geometry', async () => {
  const [page, styles] = await Promise.all([
    read('src/blocks/staraigc/contact-page.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.doesNotMatch(page, /staraigc-contact-hero__atmosphere/);
  assert.match(
    styles,
    /\.staraigc-contact-hero::before\s*\{[\s\S]*?url\('\/meeai-contact\/contact-bg\.png'\)/
  );
  assert.match(
    styles,
    /\.staraigc-contact-hero::before\s*\{[\s\S]*?background-position:\s*center/
  );
  assert.match(
    styles,
    /\.staraigc-contact-hero::before\s*\{[\s\S]*?background-size:\s*cover/
  );
});

test('contact hero reuses the homepage and about entrance choreography', async () => {
  const [page, styles] = await Promise.all([
    read('src/blocks/staraigc/contact-page.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(
    page,
    /className="staraigc-contact-hero__eyebrow mee-about-pill mee-about-hero-support-reveal"/
  );
  assert.match(page, /<span aria-hidden="true"\s*\/?>\s*联系我们/);
  assert.match(page, /<h1 className="mee-about-hero-title-reveal">/);
  assert.match(
    styles,
    /\.staraigc-contact-hero__copy\s*\{[^}]*justify-content:\s*flex-start[^}]*padding-top:\s*240px/s
  );
  assert.match(
    styles,
    /\.staraigc-contact-hero__eyebrow\s*\{[^}]*display:\s*inline-flex[^}]*min-height:\s*38px[^}]*align-items:\s*center[^}]*justify-content:\s*center/s
  );
  assert.match(
    styles,
    /\.staraigc-contact-hero h1\s*\{[^}]*font-size:\s*clamp\(58px, 8\.35vw, 120px\)[^}]*line-height:\s*1/s
  );
  assert.match(
    styles,
    /@media \(max-width:\s*767px\)[\s\S]*?\.staraigc-contact-hero__copy\s*\{[^}]*padding-top:\s*max\(222px,/s
  );
  assert.match(
    styles,
    /@media \(max-width:\s*767px\)[\s\S]*?\.staraigc-contact-hero h1\s*\{[^}]*font-size:\s*52px[^}]*line-height:\s*1\.02/s
  );
});

test('contact page ships the reference visual locally', async () => {
  await Promise.all([
    access(new URL('public/meeai-contact/ai-hand.png', root)),
    access(new URL('public/meeai-contact/contact-bg.png', root)),
  ]);
});
