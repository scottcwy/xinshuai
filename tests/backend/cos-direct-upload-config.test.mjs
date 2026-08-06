import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const validEnvironment = {
  STARAIGC_ENV: 'production',
  ASSIGNMENT_VIDEO_UPLOAD_PROVIDER: 'COS',
  COS_BUCKET: 'shipany-media-1250000000',
  COS_REGION: 'ap-nanjing',
  COS_SECRET_ID: 'secret-id-only-for-test',
  COS_SECRET_KEY: 'secret-key-only-for-test',
  COS_STS_ENDPOINT: 'sts.tencentcloudapi.com',
  R2_PRIVATE_BUCKET: 'shipany-media-1250000000',
  R2_PRIVATE_ENDPOINT: 'https://cos.ap-nanjing.myqcloud.com',
  R2_PRIVATE_ACCESS_KEY: 'private-access-key-only-for-test',
  R2_PRIVATE_SECRET_KEY: 'private-secret-key-only-for-test',
  R2_PRIVATE_REGION: 'ap-nanjing',
};

test('COS configuration requires all five COS variables and hides values', async () => {
  const { validateCosDirectUploadConfig } =
    await import('../../src/config/cos-direct-upload.mjs');

  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        COS_BUCKET: '',
        COS_REGION: '',
        COS_SECRET_ID: '',
        COS_SECRET_KEY: '',
        COS_STS_ENDPOINT: '',
      }),
    (error) => {
      assert.equal(error.code, 'COS_STS_UNAVAILABLE');
      assert.match(error.message, /COS_BUCKET/);
      assert.match(error.message, /COS_STS_ENDPOINT/);
      assert.doesNotMatch(error.message, /secret-id-only-for-test/);
      assert.doesNotMatch(error.message, /secret-key-only-for-test/);
      return true;
    }
  );
});

test('validated COS config does not return private R2 credentials', async () => {
  const { validateCosDirectUploadConfig } =
    await import('../../src/config/cos-direct-upload.mjs');

  const config = validateCosDirectUploadConfig(validEnvironment);
  assert.deepEqual(Object.keys(config).sort(), [
    'bucket',
    'region',
    'secretId',
    'secretKey',
    'stsEndpoint',
  ]);
});

test('COS and R2 private bucket names must match exactly', async () => {
  const { validateCosDirectUploadConfig } =
    await import('../../src/config/cos-direct-upload.mjs');

  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        R2_PRIVATE_BUCKET: 'another-private-bucket-1250000000',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
});

test('COS and R2 private regions must match and match the COS endpoint', async () => {
  const { validateCosDirectUploadConfig } =
    await import('../../src/config/cos-direct-upload.mjs');

  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        R2_PRIVATE_REGION: 'ap-guangzhou',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        R2_PRIVATE_ENDPOINT: 'https://cos.ap-guangzhou.myqcloud.com',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
});

test('COS validation requires the complete private R2 configuration', async () => {
  const { validateCosDirectUploadConfig } =
    await import('../../src/config/cos-direct-upload.mjs');

  for (const key of [
    'R2_PRIVATE_BUCKET',
    'R2_PRIVATE_ENDPOINT',
    'R2_PRIVATE_ACCESS_KEY',
    'R2_PRIVATE_SECRET_KEY',
    'R2_PRIVATE_REGION',
  ]) {
    assert.throws(
      () =>
        validateCosDirectUploadConfig({
          ...validEnvironment,
          [key]: '',
        }),
      (error) => error.code === 'COS_STS_UNAVAILABLE'
    );
  }
});

test('COS STS endpoint is fail-closed and accepts only global or matching regional Tencent endpoints', async () => {
  const { validateCosDirectUploadConfig } =
    await import('../../src/config/cos-direct-upload.mjs');

  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        COS_STS_ENDPOINT: '',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
  assert.doesNotThrow(() => validateCosDirectUploadConfig(validEnvironment));
  assert.doesNotThrow(() =>
    validateCosDirectUploadConfig({
      ...validEnvironment,
      COS_STS_ENDPOINT: 'sts.ap-nanjing.tencentcloudapi.com',
    })
  );
  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        COS_STS_ENDPOINT: 'sts.ap-guangzhou.tencentcloudapi.com',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
  assert.throws(
    () =>
      validateCosDirectUploadConfig({
        ...validEnvironment,
        COS_STS_ENDPOINT: 'sts.example.com',
      }),
    (error) => error.code === 'COS_STS_UNAVAILABLE'
  );
});

test('production preflight requires COS and treats the provider case-insensitively', async () => {
  const { validateProductionEnvironment } =
    await import('../../scripts/prodlike-compose-config.mjs');

  assert.doesNotThrow(() =>
    validateProductionEnvironment({
      ...validEnvironment,
      ASSIGNMENT_VIDEO_UPLOAD_PROVIDER: 'cos',
    })
  );
  assert.throws(
    () =>
      validateProductionEnvironment({
        ...validEnvironment,
        ASSIGNMENT_VIDEO_UPLOAD_PROVIDER: 'minio',
      }),
    /COS/
  );
  assert.throws(
    () =>
      validateProductionEnvironment({
        ...validEnvironment,
        ASSIGNMENT_VIDEO_UPLOAD_PROVIDER: '',
      }),
    /COS/
  );
  assert.throws(
    () =>
      validateProductionEnvironment({
        ...validEnvironment,
        STARAIGC_ENV: 'local-prodlike',
      }),
    /STARAIGC_ENV=production/
  );
});

test('Compose declares COS for app and worker without injecting backup credentials', async () => {
  const compose = await read('compose.prodlike.yml');
  const appEnvironment = compose.slice(
    compose.indexOf('x-app-environment:'),
    compose.indexOf('x-cvm-dns:')
  );
  for (const name of [
    'COS_BUCKET',
    'COS_REGION',
    'COS_SECRET_ID',
    'COS_SECRET_KEY',
    'COS_STS_ENDPOINT',
    'ASSIGNMENT_VIDEO_UPLOAD_PROVIDER',
  ]) {
    assert.match(appEnvironment, new RegExp(`${name}: \\$\\{${name}`));
  }
  assert.doesNotMatch(appEnvironment, /R2_BACKUP_/);
  assert.doesNotMatch(compose, /R2_BACKUP_/);
  assert.match(compose, /app:[\s\S]*environment: \*app-environment/);
  assert.match(compose, /media-worker:[\s\S]*environment: \*app-environment/);
});

test('production validation command and runtime logs never print COS secret values', async () => {
  const [packageJson, validator, worker, sts] = await Promise.all([
    read('package.json'),
    read('scripts/validate-production-config.mjs'),
    read('src/workers/media.ts'),
    read('src/modules/media/cos-sts.ts'),
  ]);
  assert.match(
    packageJson,
    /"ops:validate": "node scripts\/validate-production-config\.mjs"/
  );
  for (const source of [validator, worker, sts]) {
    assert.doesNotMatch(
      source,
      /console\.(log|error)\([^\n]*(COS_SECRET|secretKey|secretId)/i
    );
  }
});
