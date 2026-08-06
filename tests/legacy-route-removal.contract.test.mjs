import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

const RETIRED_ROUTE_FILES = [
  'src/routes/academy/$courseId.tsx',
  'src/routes/pricing.tsx',
  'src/routes/api/payment/checkout.ts',
  'src/routes/api/payment/callback.ts',
  'src/routes/api/payment/notify/$provider.ts',
  'src/routes/api/apikeys.ts',
  'src/routes/api/credits.ts',
  'src/routes/api/admin/orders.ts',
  'src/routes/api/admin/subscriptions.ts',
  'src/routes/api/admin/credits.ts',
  'src/routes/api/admin/users/credits.ts',
  'src/routes/api/admin/invite-codes.ts',
  'src/routes/api/invite-codes/validate.ts',
  'src/routes/api/invite-codes/redeem.ts',
  'src/routes/admin/payments.tsx',
  'src/routes/admin/subscriptions.tsx',
  'src/routes/admin/credits.tsx',
  'src/routes/admin/invite-codes.tsx',
  'src/routes/(auth)/redeem-invite.tsx',
  'src/routes/api/storage/upload-image.ts',
];

async function exists(relativePath) {
  try {
    await access(new URL(relativePath, root));
    return true;
  } catch {
    return false;
  }
}

test('retired route files are absent from the source tree', async () => {
  const present = (
    await Promise.all(
      RETIRED_ROUTE_FILES.map(async (path) =>
        (await exists(path)) ? path : null
      )
    )
  ).filter(Boolean);

  assert.deepEqual(present, []);
});

test('public navigation and discovery metadata do not advertise pricing', async () => {
  const paths = [
    'src/blocks/header.tsx',
    'src/routes/sitemap[.]xml.ts',
    'src/routes/llms[.]txt.ts',
    'src/routes/llms-full[.]txt.ts',
  ];
  const sources = await Promise.all(
    paths.map((path) => readFile(new URL(path, root), 'utf8'))
  );

  for (const source of sources) {
    assert.doesNotMatch(source, /['"`]\/pricing(?:['"`]|[/?])/);
  }
});

test('the academy catalog keeps the learner route as its only course entry', async () => {
  const catalog = await readFile(
    new URL('src/blocks/staraigc/academy-page.tsx', root),
    'utf8'
  );

  assert.match(catalog, /\/learn\/courses\/\$\{course\.id\}/);
  assert.doesNotMatch(catalog, /\/academy\/\$\{course\.id\}/);
  assert.equal(await exists('src/routes/academy/$courseId.tsx'), false);
});

test('retired user-credit path cannot fall through to the dynamic user route', async () => {
  const source = await readFile(
    new URL('src/routes/api/admin/users/$userId.ts', root),
    'utf8'
  );

  assert.match(source, /RETIRED_USER_ROUTE_IDS/);
  assert.match(source, /new Set\(\['credits'\]\)/);
  assert.match(source, /respErr\('NOT_FOUND'\)/);
});
