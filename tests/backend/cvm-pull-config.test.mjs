import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { pullProductionConfig } from '../../scripts/cvm-pull-config.mjs';
import { parseEnvText } from '../../scripts/validate-production-env.mjs';

test('CVM config pull uses role credentials and writes a 600 merged env file', async () => {
  let includeGhcrToken = true;
  let ghcrTokenValue = 'ghcr-token';
  let includeReleaseManagedImage = false;
  const secretRequestHeaders = [];
  const server = createServer(async (request, response) => {
    if (request.url === '/metadata') {
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          TmpSecretId: 'tmp-id',
          TmpSecretKey: 'tmp-key',
          Token: 'tmp-token',
        })
      );
      return;
    }
    let body = '';
    for await (const chunk of request) body += chunk;
    secretRequestHeaders.push(request.headers);
    const secretId = JSON.parse(body).SecretId;
    response.setHeader('content-type', 'application/json');
    const values =
      secretId === 'runtime-secret'
        ? {
            AUTH_SECRET: 'runtime-secret',
            R2_PUBLIC_BUCKET: 'public',
            ...(includeReleaseManagedImage
              ? {
                  APP_IMAGE: `ghcr.io/example/staraigc-app@sha256:${'a'.repeat(64)}`,
                }
              : {}),
          }
        : {
            BACKUP_BUCKET: 'backup',
            BACKUP_R2_ENDPOINT: 'https://r2.example',
            GHCR_USERNAME: 'deploy-bot',
            ...(includeGhcrToken ? { GHCR_TOKEN: ghcrTokenValue } : {}),
          };
    response.end(
      JSON.stringify({ Response: { SecretString: JSON.stringify(values) } })
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-config-'));
  const outputPath = path.join(directory, '.env.production');

  try {
    await pullProductionConfig({
      TENCENTCLOUD_REGION: 'ap-guangzhou',
      TENCENTCLOUD_RUNTIME_SECRET_ID: 'runtime-secret',
      TENCENTCLOUD_OPS_SECRET_ID: 'ops-secret',
      TENCENTCLOUD_METADATA_ROLE_URL: `http://127.0.0.1:${address.port}/metadata`,
      TENCENTCLOUD_SSM_ENDPOINT: `127.0.0.1:${address.port}`,
      TENCENTCLOUD_SSM_URL: `http://127.0.0.1:${address.port}/ssm`,
      PRODUCTION_ENV_FILE: outputPath,
      GHCR_TOKEN_FILE: path.join(directory, '.ghcr-token'),
    });
    const values = parseEnvText(await readFile(outputPath, 'utf8'));
    assert.equal(values.AUTH_SECRET, 'runtime-secret');
    assert.equal(values.BACKUP_BUCKET, 'backup');
    assert.equal(values.GHCR_USERNAME, 'deploy-bot');
    assert.equal(values.GHCR_TOKEN, undefined);
    assert.equal(values.TARGET_PLATFORM, 'linux/amd64');
    assert.equal(secretRequestHeaders[0]['x-tc-action'], 'GetSecretValue');
    assert.equal(secretRequestHeaders[0]['x-tc-region'], 'ap-guangzhou');
    assert.equal(secretRequestHeaders[0]['x-tc-token'], 'tmp-token');
    assert.match(
      secretRequestHeaders[0].authorization,
      /^TC3-HMAC-SHA256 Credential=tmp-id\//
    );
    assert.equal((await stat(outputPath)).mode & 0o777, 0o600);
    assert.equal(
      (await stat(path.join(directory, '.ghcr-token'))).mode & 0o777,
      0o600
    );

    includeGhcrToken = false;
    await pullProductionConfig({
      TENCENTCLOUD_REGION: 'ap-guangzhou',
      TENCENTCLOUD_RUNTIME_SECRET_ID: 'runtime-secret',
      TENCENTCLOUD_OPS_SECRET_ID: 'ops-secret',
      TENCENTCLOUD_METADATA_ROLE_URL: `http://127.0.0.1:${address.port}/metadata`,
      TENCENTCLOUD_SSM_ENDPOINT: `127.0.0.1:${address.port}`,
      TENCENTCLOUD_SSM_URL: `http://127.0.0.1:${address.port}/ssm`,
      PRODUCTION_ENV_FILE: outputPath,
      GHCR_TOKEN_FILE: path.join(directory, '.ghcr-token'),
    });
    await assert.rejects(stat(path.join(directory, '.ghcr-token')), {
      code: 'ENOENT',
    });

    includeGhcrToken = true;
    ghcrTokenValue = 'replace-with-a-package-read-token';
    const beforePlaceholderToken = await readFile(outputPath, 'utf8');
    await assert.rejects(
      pullProductionConfig({
        NODE_ENV: 'production',
        TENCENTCLOUD_REGION: 'ap-guangzhou',
        TENCENTCLOUD_RUNTIME_SECRET_ID: 'runtime-secret',
        TENCENTCLOUD_OPS_SECRET_ID: 'ops-secret',
        TENCENTCLOUD_METADATA_ROLE_URL: `http://127.0.0.1:${address.port}/metadata`,
        TENCENTCLOUD_SSM_ENDPOINT: `127.0.0.1:${address.port}`,
        TENCENTCLOUD_SSM_URL: `http://127.0.0.1:${address.port}/ssm`,
        PRODUCTION_ENV_FILE: outputPath,
        GHCR_TOKEN_FILE: path.join(directory, '.ghcr-token'),
      }),
      /GHCR_TOKEN.*placeholder/
    );
    assert.equal(await readFile(outputPath, 'utf8'), beforePlaceholderToken);

    ghcrTokenValue = 'ghcr-token';
    includeGhcrToken = false;
    const beforeInvalidPull = await readFile(outputPath, 'utf8');
    await assert.rejects(
      pullProductionConfig(
        {
          NODE_ENV: 'production',
          TENCENTCLOUD_REGION: 'ap-guangzhou',
          TENCENTCLOUD_RUNTIME_SECRET_ID: 'runtime-secret',
          TENCENTCLOUD_OPS_SECRET_ID: 'ops-secret',
          TENCENTCLOUD_METADATA_ROLE_URL: `http://127.0.0.1:${address.port}/metadata`,
          TENCENTCLOUD_SSM_ENDPOINT: `127.0.0.1:${address.port}`,
          TENCENTCLOUD_SSM_URL: `http://127.0.0.1:${address.port}/ssm`,
          PRODUCTION_ENV_FILE: outputPath,
          GHCR_TOKEN_FILE: path.join(directory, '.ghcr-token'),
        },
        { skipHostArch: true }
      ),
      /COMPOSE_PROJECT_NAME|DATABASE_URL|AUTH_URL/
    );
    assert.equal(await readFile(outputPath, 'utf8'), beforeInvalidPull);

    includeReleaseManagedImage = true;
    await assert.rejects(
      pullProductionConfig(
        {
          NODE_ENV: 'production',
          TENCENTCLOUD_REGION: 'ap-guangzhou',
          TENCENTCLOUD_RUNTIME_SECRET_ID: 'runtime-secret',
          TENCENTCLOUD_OPS_SECRET_ID: 'ops-secret',
          TENCENTCLOUD_METADATA_ROLE_URL: `http://127.0.0.1:${address.port}/metadata`,
          TENCENTCLOUD_SSM_ENDPOINT: `127.0.0.1:${address.port}`,
          TENCENTCLOUD_SSM_URL: `http://127.0.0.1:${address.port}/ssm`,
          PRODUCTION_ENV_FILE: outputPath,
          GHCR_TOKEN_FILE: path.join(directory, '.ghcr-token'),
        },
        { skipHostArch: true }
      ),
      /release-managed image keys/
    );
    assert.equal(await readFile(outputPath, 'utf8'), beforeInvalidPull);
  } finally {
    server.close();
  }
});
