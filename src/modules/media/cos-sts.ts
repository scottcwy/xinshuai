import { createHash, createHmac } from 'node:crypto';

import { envConfigs } from '@/config';

import { assertKeyBucketClass } from './keys';

type CosStsError = Error & { code: string };

function cosStsError(code: string, message: string): CosStsError {
  const error = new Error(message) as CosStsError;
  error.code = code;
  return error;
}

function sha256Hex(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmacSha256Hex(key: Buffer | string, value: string) {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

/**
 * Signs the Tencent Cloud TC3-HMAC-SHA256 canonical request and returns the
 * STS GetFederationToken API payload. Permanent SecretId/SecretKey are used
 * only on the server; the response contains short-lived temporary credentials.
 */
async function requestStsToken(input: {
  secretId: string;
  secretKey: string;
  region: string;
  endpoint: string;
  sessionName: string;
  policy: Record<string, unknown>;
  durationSeconds: number;
  now?: Date;
}) {
  const now = input.now || new Date();
  const service = 'sts';
  const host = input.endpoint;
  const timestamp = Math.floor(now.getTime() / 1000);
  const date = new Date(timestamp * 1000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '');

  const payload = JSON.stringify({
    Name: input.sessionName,
    Policy: JSON.stringify(input.policy),
    DurationSeconds: input.durationSeconds,
  });

  const canonicalHeaders = [
    `content-type:application/json; charset=utf-8`,
    `host:${host}`,
    `x-tc-action:getfederationtoken`,
  ].join('\n');
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256Hex(payload),
  ].join('\n');

  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const secretDate = hmacSha256Hex('TC3' + input.secretKey, date);
  const secretService = hmacSha256Hex(secretDate, service);
  const secretSigning = hmacSha256Hex(secretService, 'tc3_request');
  const signature = hmacSha256Hex(secretSigning, stringToSign).toString('hex');

  const authorization = [
    `TC3-HMAC-SHA256 Credential=${input.secretId}/${credentialScope}`,
    `SignedHeaders=${signedHeaders}`,
    `Signature=${signature}`,
  ].join(', ');

  let response: Response;
  try {
    response = await fetch(`https://${host}`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json; charset=utf-8',
        Host: host,
        'X-TC-Action': 'GetFederationToken',
        'X-TC-Version': '2018-08-13',
        'X-TC-Timestamp': String(timestamp),
        'X-TC-Region': input.region,
      },
      body: payload,
    });
  } catch {
    throw cosStsError(
      'COS_STS_UNAVAILABLE',
      'COS 临时凭据服务暂不可用，请检查 COS 配置后重试'
    );
  }

  const body = (await response.json().catch(() => null)) as {
    Response?: {
      Credentials?: {
        TmpSecretId?: string;
        TmpSecretKey?: string;
        Token?: string;
      };
      ExpiredTime?: number;
      Error?: { Code?: string; Message?: string };
    };
  } | null;
  if (
    !response.ok ||
    !body?.Response?.Credentials?.TmpSecretId ||
    !body.Response.Credentials.TmpSecretKey ||
    !body.Response.Credentials.Token
  ) {
    throw cosStsError(
      'COS_STS_UNAVAILABLE',
      'COS 临时凭据签发失败，请检查 COS 配置后重试'
    );
  }
  const providerExpiredAt = Number(body.Response.ExpiredTime);
  const expiredAt = Number.isSafeInteger(providerExpiredAt)
    ? new Date(providerExpiredAt * 1000)
    : new Date(now.getTime() + input.durationSeconds * 1000);
  if (!Number.isFinite(expiredAt.getTime()) || expiredAt <= now) {
    throw cosStsError(
      'COS_STS_UNAVAILABLE',
      'COS 临时凭据签发失败，请检查 COS 配置后重试'
    );
  }

  return {
    credentials: {
      tmpSecretId: body.Response.Credentials.TmpSecretId,
      tmpSecretKey: body.Response.Credentials.TmpSecretKey,
      token: body.Response.Credentials.Token,
    },
    expiredAt,
  };
}

export const COS_UPLOAD_ACTIONS = [
  'name/cos:PutObject',
  'name/cos:InitiateMultipartUpload',
  'name/cos:ListMultipartUploads',
  'name/cos:ListParts',
  'name/cos:UploadPart',
  'name/cos:CompleteMultipartUpload',
  'name/cos:AbortMultipartUpload',
] as const;

/**
 * Builds a least-privilege STS policy bound to one bucket and one object key.
 * Uses the bucket owner appid extracted from the bucket name (bucket-appid).
 */
export function cosStsPolicy(input: {
  bucket: string;
  region: string;
  key: string;
}) {
  if (
    !input.bucket.trim() ||
    !input.region.trim() ||
    !input.key.trim() ||
    input.bucket !== input.bucket.trim() ||
    input.region !== input.region.trim()
  ) {
    throw cosStsError('COS_STS_UNAVAILABLE', 'COS 直传配置或对象 Key 无效');
  }
  try {
    assertKeyBucketClass(input.key, 'private-business');
  } catch {
    throw cosStsError('COS_STS_UNAVAILABLE', 'COS 直传对象 Key 无效');
  }
  const appidMatch = input.bucket.match(/^(?:.*)-(\d+)$/);
  const appid = appidMatch?.[1] || '';
  if (!appid || /[?*\\]/.test(input.bucket)) {
    throw cosStsError('COS_STS_UNAVAILABLE', 'COS Bucket 配置无效');
  }
  const resource = `qcs::cos:${input.region}:uid/${appid}:${input.bucket}/${input.key}`;
  return {
    version: '2.0',
    statement: [
      {
        effect: 'allow',
        action: [...COS_UPLOAD_ACTIONS],
        resource: [resource],
      },
    ],
  };
}

/**
 * Issues short-lived COS upload credentials for one server-generated object
 * key. Throws COS_STS_UNAVAILABLE when COS env config is missing.
 */
export type CosUploadCredentials = {
  tmpSecretId: string;
  tmpSecretKey: string;
  token: string;
};

export async function issueCosUploadCredentials(input: {
  bucket: string;
  region: string;
  key: string;
  durationSeconds?: number;
  now?: Date;
}) {
  const secretId = envConfigs.cos_secret_id.trim();
  const secretKey = envConfigs.cos_secret_key.trim();
  const region = input.region || envConfigs.cos_region.trim();
  const endpoint =
    envConfigs.cos_sts_endpoint.trim() || 'sts.tencentcloudapi.com';
  const durationSeconds = input.durationSeconds ?? 7200;
  if (
    !secretId ||
    !secretKey ||
    !region ||
    !input.bucket ||
    !input.key ||
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds < 60 ||
    durationSeconds > 7200 ||
    !/^[A-Za-z0-9.-]+(?::\d+)?$/.test(endpoint)
  ) {
    throw cosStsError(
      'COS_STS_UNAVAILABLE',
      'COS 直传未配置（缺少 COS_BUCKET/COS_REGION/COS_SECRET_*）'
    );
  }
  return requestStsToken({
    secretId,
    secretKey,
    region,
    endpoint,
    sessionName: 'assignment-media-upload',
    policy: cosStsPolicy({ bucket: input.bucket, region, key: input.key }),
    durationSeconds,
    now: input.now,
  });
}
