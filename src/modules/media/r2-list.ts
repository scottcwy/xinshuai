import { buildS3ObjectUrl } from '@/core/storage/object-url';

/**
 * Injectable R2 ListObjectsV2 pagination adapter.
 *
 * Provides read-only S3 ListObjectsV2 listing with continuation-token
 * pagination. Accepts a `fetch`-compatible callable so the caller can inject
 * an aws4fetch AwsClient or any HTTP client with signed headers.  Never
 * issues PUT/DELETE requests and does not depend on global envConfigs.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ListObjectsV2Input {
  fetch: (request: Request) => Promise<Response>;
  endpoint: string;
  bucket: string;
  prefix: string;
  delimiter?: string;
  maxKeys?: number;
  continuationToken?: string;
}

export interface R2Object {
  key: string;
  size: number;
}

export interface ListObjectsV2Result {
  isTruncated: boolean;
  keyCount: number;
  contents: R2Object[];
  totalBytes: number;
  nextContinuationToken?: string;
}

export interface PaginateAllKeysInput {
  fetch: (request: Request) => Promise<Response>;
  endpoint: string;
  bucket: string;
  prefix: string;
  delimiter?: string;
  /** Safety cap — defaults to 200. The adapter will stop after this many
   * ListObjectsV2 calls even if `IsTruncated` is still true. */
  maxIterations?: number;
}

export interface PaginateAllKeysResult {
  totalBytes: number;
  keyCount: number;
  objects: R2Object[];
  isTruncated: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function r2ListError(
  message: string,
  cause?: unknown
): Error & { code: string } {
  const error = new Error(
    `R2 ListObjectsV2 failed: ${message}`,
    cause ? { cause } : undefined
  ) as Error & { code: string };
  error.code = 'MEDIA_STORAGE_UNAVAILABLE';
  return error;
}

function safeSize(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || !Number.isSafeInteger(n)) {
    throw r2ListError('invalid object size');
  }
  return n;
}

// ---------------------------------------------------------------------------
// Node does not provide a DOM parser in the supported runtime. The parser is
// deliberately bounded to the fixed S3 ListObjectsV2 response vocabulary.
// ---------------------------------------------------------------------------

function decodeXml(value: string) {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function tagPattern(localName: string) {
  return new RegExp(
    `<(?:(?:[A-Za-z_][\\w.-]*):)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:(?:[A-Za-z_][\\w.-]*):)?${localName}>`,
    'i'
  );
}

function textContent(parent: string, localName: string): string | undefined {
  const match = parent.match(tagPattern(localName));
  if (!match) return undefined;
  return decodeXml(match[1].replace(/<[^>]+>/g, '').trim());
}

function blocks(parent: string, localName: string) {
  const pattern = new RegExp(
    `<(?:(?:[A-Za-z_][\\w.-]*):)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:(?:[A-Za-z_][\\w.-]*):)?${localName}>`,
    'gi'
  );
  return [...parent.matchAll(pattern)].map((match) => match[1]);
}

function buildUrl(input: ListObjectsV2Input): URL {
  const url = new URL(
    buildS3ObjectUrl({
      endpoint: input.endpoint,
      bucket: input.bucket,
      key: '',
    })
  );
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', input.prefix);
  if (input.delimiter) url.searchParams.set('delimiter', input.delimiter);
  url.searchParams.set('max-keys', String(input.maxKeys ?? 1000));
  if (input.continuationToken)
    url.searchParams.set('continuation-token', input.continuationToken);
  return url;
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

export async function listObjectsV2(
  input: ListObjectsV2Input
): Promise<ListObjectsV2Result> {
  const url = buildUrl(input);

  let response: Response;
  try {
    response = await input.fetch(new Request(url));
  } catch (err) {
    throw r2ListError(`network request error: ${String(err)}`, err);
  }

  if (!response.ok) {
    throw r2ListError(
      `HTTP ${response.status} for ${input.bucket}/${input.prefix}`
    );
  }

  let text: string;
  try {
    text = await response.text();
  } catch (err) {
    throw r2ListError('failed to read response body', err);
  }

  if (!/<(?:(?:[A-Za-z_][\w.-]*):)?ListBucketResult(?:\s[^>]*)?>/i.test(text)) {
    throw r2ListError('malformed XML response');
  }

  const root = text;
  const truncatedText = textContent(root, 'IsTruncated');
  if (truncatedText !== 'true' && truncatedText !== 'false') {
    throw r2ListError('missing IsTruncated');
  }
  const isTruncated = truncatedText === 'true';
  const rawKeyCount = textContent(root, 'KeyCount');
  const keyCount = rawKeyCount === undefined ? 0 : Number(rawKeyCount);
  if (!Number.isSafeInteger(keyCount) || keyCount < 0) {
    throw r2ListError('invalid KeyCount');
  }
  const nextContinuationToken = textContent(root, 'NextContinuationToken');
  if (isTruncated && !nextContinuationToken) {
    throw r2ListError('missing continuation token');
  }

  const contents: R2Object[] = [];
  for (const node of blocks(root, 'Contents')) {
    const key = textContent(node, 'Key');
    if (!key) continue; // malformed <Contents> without Key — skip
    const size = safeSize(textContent(node, 'Size'));
    contents.push({ key, size });
  }

  const actualKeyCount = keyCount || contents.length;
  if (keyCount && keyCount < contents.length) {
    throw r2ListError('KeyCount does not match contents');
  }
  const totalBytes = contents.reduce((total, object) => {
    const next = total + object.size;
    if (!Number.isSafeInteger(next)) throw r2ListError('object size overflow');
    return next;
  }, 0);

  return {
    isTruncated,
    keyCount: actualKeyCount,
    contents,
    totalBytes,
    ...(nextContinuationToken ? { nextContinuationToken } : {}),
  };
}

// ---------------------------------------------------------------------------
// Convenience: paginate all pages, sum sizes
// ---------------------------------------------------------------------------

export async function paginateAllKeys(
  input: PaginateAllKeysInput
): Promise<PaginateAllKeysResult> {
  const maxIterations = input.maxIterations ?? 200;
  let totalBytes = 0;
  let totalKeys = 0;
  const objects: R2Object[] = [];
  let token: string | undefined;
  let isTruncated = false;

  for (let i = 0; i < maxIterations; i++) {
    const page = await listObjectsV2({
      fetch: input.fetch,
      endpoint: input.endpoint,
      bucket: input.bucket,
      prefix: input.prefix,
      delimiter: input.delimiter,
      continuationToken: token,
    });

    totalKeys += page.keyCount;
    isTruncated = page.isTruncated;
    objects.push(...page.contents);
    totalBytes += page.totalBytes;
    if (!Number.isSafeInteger(totalBytes)) {
      throw r2ListError('object size overflow');
    }

    if (!page.isTruncated || !page.nextContinuationToken) break;
    token = page.nextContinuationToken;
  }

  if (isTruncated) throw r2ListError('pagination limit exceeded');

  return { totalBytes, keyCount: totalKeys, objects, isTruncated };
}
