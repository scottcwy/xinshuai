const COS_STS_UNAVAILABLE = 'COS_STS_UNAVAILABLE';
const GLOBAL_STS_ENDPOINT = 'sts.tencentcloudapi.com';

const COS_ENV_KEYS = [
  'COS_BUCKET',
  'COS_REGION',
  'COS_SECRET_ID',
  'COS_SECRET_KEY',
  'COS_STS_ENDPOINT',
];

const R2_PRIVATE_ENV_KEYS = [
  'R2_PRIVATE_BUCKET',
  'R2_PRIVATE_ENDPOINT',
  'R2_PRIVATE_ACCESS_KEY',
  'R2_PRIVATE_SECRET_KEY',
  'R2_PRIVATE_REGION',
];

function configError(message) {
  const error = new Error(message);
  error.code = COS_STS_UNAVAILABLE;
  return error;
}

function envValue(environment, key) {
  return typeof environment?.[key] === 'string' ? environment[key].trim() : '';
}

function parseHttpsHost(value, key) {
  let url;
  try {
    url = new URL(value.includes('://') ? value : `https://${value}`);
  } catch {
    throw configError(`${key} 必须是有效的 HTTPS endpoint`);
  }

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw configError(`${key} 必须是无路径的 HTTPS endpoint`);
  }
  return url.hostname.toLowerCase();
}

function cosEndpointRegion(endpoint) {
  const match = endpoint.match(/(?:^|\.)cos\.([a-z0-9-]+)\.myqcloud\.com$/i);
  return match?.[1]?.toLowerCase() || '';
}

function stsEndpointRegion(endpoint) {
  if (endpoint === GLOBAL_STS_ENDPOINT) return null;
  const match =
    endpoint.match(/^sts\.([a-z0-9-]+)\.tencentcloudapi\.com$/i) ||
    endpoint.match(/^([a-z0-9-]+)\.sts\.tencentcloudapi\.com$/i);
  return match?.[1]?.toLowerCase() || '';
}

function assertTencentStsEndpoint(endpoint, region) {
  const stsRegion = stsEndpointRegion(endpoint);
  if (stsRegion === null || stsRegion === region) return;
  throw configError('COS_STS_ENDPOINT 必须是腾讯云 STS endpoint 且地域匹配');
}

export function normalizeAssignmentVideoUploadProvider(value) {
  const provider = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return provider;
}

export function validateCosDirectUploadConfig(environment = process.env) {
  const missingCos = COS_ENV_KEYS.filter((key) => !envValue(environment, key));
  if (missingCos.length > 0) {
    throw configError(`COS 直传配置不完整，请配置: ${missingCos.join(', ')}`);
  }

  const missingPrivate = R2_PRIVATE_ENV_KEYS.filter(
    (key) => !envValue(environment, key)
  );
  if (missingPrivate.length > 0) {
    throw configError(
      `COS 直传依赖的私有存储配置不完整，请配置: ${missingPrivate.join(', ')}`
    );
  }

  const bucket = envValue(environment, 'COS_BUCKET');
  const region = envValue(environment, 'COS_REGION').toLowerCase();
  const privateBucket = envValue(environment, 'R2_PRIVATE_BUCKET');
  const privateRegion = envValue(
    environment,
    'R2_PRIVATE_REGION'
  ).toLowerCase();
  if (bucket !== privateBucket) {
    throw configError('COS_BUCKET 必须与 R2_PRIVATE_BUCKET 一致');
  }
  if (region !== privateRegion) {
    throw configError('COS_REGION 必须与 R2_PRIVATE_REGION 一致');
  }

  const privateEndpoint = parseHttpsHost(
    envValue(environment, 'R2_PRIVATE_ENDPOINT'),
    'R2_PRIVATE_ENDPOINT'
  );
  const endpointRegion = cosEndpointRegion(privateEndpoint);
  if (!endpointRegion || endpointRegion !== region) {
    throw configError('COS_REGION 必须与 R2_PRIVATE_ENDPOINT 的 COS 地域一致');
  }

  const stsEndpoint = parseHttpsHost(
    envValue(environment, 'COS_STS_ENDPOINT'),
    'COS_STS_ENDPOINT'
  );
  assertTencentStsEndpoint(stsEndpoint, region);

  return {
    bucket,
    region,
    secretId: envValue(environment, 'COS_SECRET_ID'),
    secretKey: envValue(environment, 'COS_SECRET_KEY'),
    stsEndpoint,
  };
}

export function getCosDirectUploadConfig(environment = process.env) {
  return validateCosDirectUploadConfig(environment);
}

export function validateProductionCosDirectUploadConfig(
  environment = process.env
) {
  if (
    normalizeAssignmentVideoUploadProvider(
      environment?.ASSIGNMENT_VIDEO_UPLOAD_PROVIDER
    ) !== 'cos'
  ) {
    throw configError('生产环境视频上传必须使用 COS provider');
  }
  return validateCosDirectUploadConfig(environment);
}

export { COS_ENV_KEYS, GLOBAL_STS_ENDPOINT };
