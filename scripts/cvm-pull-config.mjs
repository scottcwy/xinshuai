import { createHash, createHmac } from 'node:crypto';
import {
  chmod,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  IMAGE_NAMES,
  isPlaceholder,
  parseEnvText,
  validateProductionEnvironment,
} from './validate-production-env.mjs';

const METADATA_ROLE_URL =
  'http://metadata.tencentyun.com/latest/meta-data/cvm-role';
const DEFAULT_SSM_ENDPOINT = 'ssm.tencentcloudapi.com';
const DEPLOYMENT_KEYS = [
  'COMPOSE_PROJECT_NAME',
  'COMPOSE_PULL_POLICY',
  'GHCR_IMAGE_PREFIX',
  'TARGET_PLATFORM',
  'CVM_HEALTHCHECK_URL',
];
const HOST_ONLY_SECRET_KEYS = ['GHCR_TOKEN'];

function required(value, name) {
  if (!value?.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

function hmac(key, value) {
  return createHmac('sha256', key).update(value).digest();
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function credentialFields(value) {
  if (!value || typeof value !== 'object') return null;
  const source = value.Credentials || value.credentials || value;
  const secretId =
    source.TmpSecretId ||
    source.tmpSecretId ||
    source.SecretId ||
    source.secretId;
  const secretKey =
    source.TmpSecretKey ||
    source.tmpSecretKey ||
    source.SecretKey ||
    source.secretKey;
  const token =
    source.Token || source.TokenValue || source.token || source.sessionToken;
  if (!secretId || !secretKey) return null;
  return {
    secretId: String(secretId),
    secretKey: String(secretKey),
    token: token ? String(token) : '',
  };
}

async function fetchText(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(
      Number(process.env.TENCENTCLOUD_HTTP_TIMEOUT_MS || 5000)
    ),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`request failed with HTTP ${response.status}`);
  return text;
}

async function getCvmRoleCredentials(env) {
  const staticCredentials = credentialFields({
    SecretId: env.TENCENTCLOUD_SECRET_ID,
    SecretKey: env.TENCENTCLOUD_SECRET_KEY,
    Token: env.TENCENTCLOUD_TOKEN,
  });
  if (staticCredentials) return staticCredentials;

  const metadataUrl = env.TENCENTCLOUD_METADATA_ROLE_URL || METADATA_ROLE_URL;
  const metadataHeaders = env.TENCENTCLOUD_METADATA_TOKEN
    ? { 'X-aws-ec2-metadata-token': env.TENCENTCLOUD_METADATA_TOKEN }
    : undefined;
  const roleResponse = await fetchText(metadataUrl, {
    headers: metadataHeaders,
  });
  const directCredentials = roleResponse.trim().startsWith('{')
    ? credentialFields(parseJson(roleResponse, 'CVM role response'))
    : null;
  if (directCredentials) return directCredentials;

  const roleName = required(roleResponse, 'CVM instance role');
  const credentialsResponse = await fetchText(
    `${metadataUrl.replace(/\/$/, '')}/${encodeURIComponent(roleName)}`,
    { headers: metadataHeaders }
  );
  const credentials = credentialFields(
    parseJson(credentialsResponse, 'CVM credentials response')
  );
  if (!credentials)
    throw new Error('CVM metadata did not return temporary credentials');
  return credentials;
}

function tc3Authorization({
  endpoint,
  region,
  action,
  payload,
  timestamp,
  credentials,
}) {
  const service = 'ssm';
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const canonicalHeaders = `content-type:${contentType}\nhost:${endpoint}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256(payload),
  ].join('\n');
  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256(canonicalRequest),
  ].join('\n');
  const secretDate = hmac(`TC3${credentials.secretKey}`, date);
  const secretService = hmac(secretDate, service);
  const secretSigning = hmac(secretService, 'tc3_request');
  const signature = createHmac('sha256', secretSigning)
    .update(stringToSign)
    .digest('hex');
  return `TC3-HMAC-SHA256 Credential=${credentials.secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

async function getSecretValue(secretId, env, credentials) {
  const endpoint = env.TENCENTCLOUD_SSM_ENDPOINT || DEFAULT_SSM_ENDPOINT;
  const region = required(env.TENCENTCLOUD_REGION, 'TENCENTCLOUD_REGION');
  const action = 'GetSecretValue';
  const payload = JSON.stringify({ SecretId: secretId });
  const timestamp = Math.floor(Date.now() / 1000);
  const headers = {
    Authorization: tc3Authorization({
      endpoint,
      region,
      action,
      payload,
      timestamp,
      credentials,
    }),
    'Content-Type': 'application/json; charset=utf-8',
    Host: endpoint,
    'X-TC-Action': action,
    'X-TC-Region': region,
    'X-TC-Timestamp': String(timestamp),
    'X-TC-Version': '2019-09-23',
  };
  if (credentials.token) headers['X-TC-Token'] = credentials.token;
  const requestUrl = env.TENCENTCLOUD_SSM_URL || `https://${endpoint}/`;
  const response = await fetch(requestUrl, {
    method: 'POST',
    headers,
    body: payload,
    signal: AbortSignal.timeout(
      Number(env.TENCENTCLOUD_HTTP_TIMEOUT_MS || 5000)
    ),
  });
  const body = await response.text();
  if (!response.ok)
    throw new Error(`Secrets Manager returned HTTP ${response.status}`);
  const result = parseJson(body, 'Secrets Manager response');
  if (result.Response?.Error) {
    throw new Error(
      `Secrets Manager error: ${result.Response.Error.Code || 'unknown'}`
    );
  }
  const secret = result.Response?.SecretString;
  if (typeof secret === 'string') return secret;
  if (typeof result.Response?.SecretBinary === 'string') {
    return Buffer.from(result.Response.SecretBinary, 'base64').toString('utf8');
  }
  throw new Error('Secrets Manager response did not contain SecretString');
}

function parseSecret(secret, label) {
  const trimmed = secret.trim();
  if (!trimmed) throw new Error(`${label} is empty`);
  if (trimmed.startsWith('{')) {
    const object = parseJson(trimmed, label);
    if (!object || Array.isArray(object) || typeof object !== 'object') {
      throw new Error(`${label} must be an object or .env text`);
    }
    const values = {};
    for (const [name, value] of Object.entries(object)) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(name))
        throw new Error(`${label} contains invalid key`);
      if (value === null || typeof value === 'object') {
        throw new Error(`${label}.${name} must be a scalar value`);
      }
      values[name] = String(value);
    }
    return values;
  }
  return parseEnvText(trimmed);
}

function mergeValues(runtime, ops, preserved) {
  const merged = { ...runtime };
  for (const [name, value] of Object.entries(ops)) {
    if (name in merged && merged[name] !== value) {
      throw new Error(`runtime and ops secrets disagree on ${name}`);
    }
    merged[name] = value;
  }
  for (const name of DEPLOYMENT_KEYS) {
    if (!(name in merged) && preserved[name]) merged[name] = preserved[name];
  }
  if (!merged.TARGET_PLATFORM) merged.TARGET_PLATFORM = 'linux/amd64';
  if (!merged.COMPOSE_PULL_POLICY) merged.COMPOSE_PULL_POLICY = 'always';
  return merged;
}

function assertSecretsDoNotDefineReleaseImages(values, label) {
  const names = IMAGE_NAMES.filter((name) => name in values);
  if (names.length) {
    throw new Error(
      `${label} must not define release-managed image keys: ${names.join(', ')}`
    );
  }
}

function encodeEnvValue(value) {
  if (/^[A-Za-z0-9_./:@%+,=-]+$/.test(value)) return value;
  return JSON.stringify(value);
}

function serializeEnv(values) {
  return `${Object.keys(values)
    .sort()
    .map((name) => `${name}=${encodeEnvValue(values[name])}`)
    .join('\n')}\n`;
}

async function readExisting(filePath) {
  try {
    return parseEnvText(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    throw error;
  }
}

async function atomicWrite(filePath, content) {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, content, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, filePath);
  await chmod(filePath, 0o600);
}

export async function pullProductionConfig(env = process.env, options = {}) {
  const outputPath = env.PRODUCTION_ENV_FILE || '/opt/staraigc/.env.production';
  const ghcrTokenPath = env.GHCR_TOKEN_FILE || '/opt/staraigc/.ghcr-token';
  const runtimeSecretId = required(
    env.TENCENTCLOUD_RUNTIME_SECRET_ID || env.RUNTIME_SECRET_ID,
    'TENCENTCLOUD_RUNTIME_SECRET_ID'
  );
  const opsSecretId = required(
    env.TENCENTCLOUD_OPS_SECRET_ID || env.OPS_SECRET_ID,
    'TENCENTCLOUD_OPS_SECRET_ID'
  );
  const credentials = await getCvmRoleCredentials(env);
  const [runtimeSecret, opsSecret] = await Promise.all([
    getSecretValue(runtimeSecretId, env, credentials),
    getSecretValue(opsSecretId, env, credentials),
  ]);
  const existing = await readExisting(outputPath);
  const release = await readExisting(join(dirname(outputPath), 'release.env'));
  const runtimeValues = parseSecret(runtimeSecret, 'runtime secret');
  const opsValues = parseSecret(opsSecret, 'ops secret');
  assertSecretsDoNotDefineReleaseImages(runtimeValues, 'runtime secret');
  assertSecretsDoNotDefineReleaseImages(opsValues, 'ops secret');
  const ghcrToken =
    opsValues.GHCR_TOKEN || runtimeValues.GHCR_TOKEN || undefined;
  if (ghcrToken && isPlaceholder(ghcrToken)) {
    throw new Error('GHCR_TOKEN contains a placeholder value');
  }
  for (const name of HOST_ONLY_SECRET_KEYS) {
    delete runtimeValues[name];
    delete opsValues[name];
  }
  const releaseImageNames = IMAGE_NAMES.filter((name) => release[name]);
  const hasReleaseImages = releaseImageNames.length === IMAGE_NAMES.length;
  if (releaseImageNames.length > 0 && !hasReleaseImages) {
    throw new Error('release.env must contain all four release-managed images');
  }
  const existingImageNames = IMAGE_NAMES.filter((name) => existing[name]);
  if (
    env.NODE_ENV === 'production' &&
    existingImageNames.length > 0 &&
    !hasReleaseImages
  ) {
    throw new Error(
      'release.env is required before production image references can be preserved'
    );
  }
  const values = mergeValues(runtimeValues, opsValues, {
    ...existing,
    ...release,
  });
  for (const name of IMAGE_NAMES) {
    delete values[name];
    if (release[name]) values[name] = release[name];
  }
  if (env.NODE_ENV === 'production') {
    validateProductionEnvironment(values, {
      skipImageRefs: !hasReleaseImages,
      skipHostArch: options.skipHostArch === true,
    });
  }
  const content = serializeEnv(values);
  if (env.CONFIG_CHECK_ONLY !== 'true') {
    await atomicWrite(outputPath, content);
    if (ghcrToken) {
      await atomicWrite(ghcrTokenPath, `${ghcrToken}\n`);
    } else {
      await unlink(ghcrTokenPath).catch((error) => {
        if (error?.code !== 'ENOENT') throw error;
      });
    }
  }
  return {
    outputPath,
    keyCount: Object.keys(values).length,
    ghcrTokenUpdated: Boolean(ghcrToken),
    ghcrTokenRemoved: !ghcrToken,
    checkOnly: env.CONFIG_CHECK_ONLY === 'true',
  };
}

if (process.argv[1]?.endsWith('/cvm-pull-config.mjs')) {
  pullProductionConfig()
    .then((result) =>
      console.log(
        JSON.stringify({ event: 'production_config_pulled', ...result })
      )
    )
    .catch((error) => {
      console.error(
        error instanceof Error ? error.message : 'production config pull failed'
      );
      process.exitCode = 1;
    });
}
