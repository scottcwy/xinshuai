import { expect, test } from '@playwright/test';

const deploymentUrl = new URL(process.env.OPS_BASE_URL!);
const allowHttp = process.env.OPS_ALLOW_HTTP === 'true';
const expectedRevision = process.env.OPS_EXPECTED_REVISION?.trim();

function expectNoStore(headers: Record<string, string>, endpoint: string) {
  expect(
    headers['cache-control'],
    `${endpoint} must not be cached by a proxy or CDN`
  ).toMatch(/(?:^|,)\s*(?:no-store|no-cache)(?:\s|,|$)/i);
}

test('health endpoints expose only stable readiness contracts', async ({
  request,
}) => {
  for (const [endpoint, status] of [
    ['/health/live', 'ok'],
    ['/health/ready', 'ready'],
  ] as const) {
    const response = await request.get(endpoint, { failOnStatusCode: false });
    expect(response.status(), `${endpoint} must return HTTP 200`).toBe(200);
    expect(response.headers()['content-type']).toContain('application/json');
    expectNoStore(response.headers(), endpoint);
    expect(await response.json()).toEqual({ status });
  }
});

test('deployed revision matches the requested readiness target', async ({
  request,
}) => {
  expect(
    expectedRevision,
    'OPS_EXPECTED_REVISION is required for deployment readiness'
  ).toBeTruthy();

  const response = await request.get('/health/version', {
    failOnStatusCode: false,
  });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/json');
  expectNoStore(response.headers(), '/health/version');
  expect(await response.json()).toEqual({ revision: expectedRevision });
});

test('edge terminates TLS and applies the production security headers', async ({
  request,
}) => {
  expect(
    deploymentUrl.protocol === 'https:' || allowHttp,
    'deployment smoke requires HTTPS outside an explicit local rehearsal'
  ).toBe(true);

  const response = await request.get('/', { failOnStatusCode: false });
  expect(response.status()).toBe(200);
  const headers = response.headers();

  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBeTruthy();
  expect(headers['permissions-policy']).toBeTruthy();
  expect(headers['content-security-policy']).toContain('default-src');
  expect(
    headers['x-frame-options'] || headers['content-security-policy'],
    'deployment must prevent cross-origin framing'
  ).toMatch(/DENY|SAMEORIGIN|frame-ancestors/i);
  expect(
    headers.server,
    'edge must not disclose its server implementation'
  ).toBe(undefined);

  if (deploymentUrl.protocol === 'https:') {
    expect(headers['strict-transport-security']).toMatch(
      /max-age=(?:31536000|[4-9]\d{7}|\d{9,})/i
    );
  }
});

test('unknown routes fail closed without implementation details', async ({
  request,
}) => {
  const path = `/__ops_missing_${Date.now()}`;
  const response = await request.get(path, { failOnStatusCode: false });
  expect(response.status()).toBe(404);

  const body = await response.text();
  expect(body).not.toMatch(
    /postgres(?:ql)?:\/\/|DATABASE_URL|AUTH_SECRET|R2_SECRET|BEGIN (?:RSA )?PRIVATE KEY|node_modules\/|\.[cm]?[jt]sx?:\d+:\d+/
  );
});

test('public entry is browser-reachable through the deployed edge', async ({
  page,
}) => {
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);
  await expect(page.locator('body')).toBeVisible();
  expect(new URL(page.url()).origin).toBe(deploymentUrl.origin);
});
