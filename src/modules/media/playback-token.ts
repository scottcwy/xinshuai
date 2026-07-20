import crypto from 'node:crypto';

// ── constants ────────────────────────────────────────────────────────────

/** Playback token lifetime: exactly 10 minutes (per API spec). */
export const PLAYBACK_TOKEN_TTL_MS = 10 * 60 * 1000;

/**
 * Supported playback scopes.
 *
 *  - `me`      → learner video playback (userId + lessonId + assetId)
 *  - `admin`   → admin media preview (userId + assetId)
 *  - `public`  → public portfolio case playback (caseId + assetId)
 */
const SCOPES = ['me', 'admin', 'public'] as const;

type Scope = (typeof SCOPES)[number];

// ── error factory ────────────────────────────────────────────────────────

type PlaybackTokenError = Error & { code: string };

function tokenError(message: string): PlaybackTokenError {
  const err = new Error(message) as PlaybackTokenError;
  err.code = 'PLAYBACK_TOKEN_INVALID';
  return err;
}

function secretError(message: string): PlaybackTokenError {
  const err = new Error(message) as PlaybackTokenError;
  err.code = 'PLAYBACK_TOKEN_SECRET_REQUIRED';
  return err;
}

// ── scope-specific field schemas ─────────────────────────────────────────

/**
 * Each scope declares which fields it expects (in order). The first byte of
 * every token payload encodes the scope index.
 */
type MeFields = { userId: string; lessonId: string; assetId: string };
type AdminFields = { userId: string; assetId: string };
type PublicFields = { caseId: string; assetId: string };

// ── binary payload format ────────────────────────────────────────────────
//
// Offset  Size   Field
// 0       4      expiresAt (uint32, unsigned seconds-since-epoch)
// 4       1      scope index (0=me, 1=admin, 2=public)
// 5       N      scope fields (length-prefixed varstrs)
//
// A varstr is one UTF-8 length byte (0..255) followed by the string bytes.
// Field order per scope:
//   me:     userId, lessonId, assetId
//   admin:  userId, assetId
//   public: caseId, assetId
//
// The payload is base64url-encoded then HMAC-SHA256'd with the service
// secret. The final token is `base64url(payload).base64url(signature)`.

function packVarStr(bytes: number[], s: string): void {
  const buf = Buffer.from(s, 'utf8');
  if (buf.length > 255) throw tokenError('scope field too long');
  bytes.push(buf.length);
  for (let i = 0; i < buf.length; i++) bytes.push(buf[i]);
}

function packUint32(bytes: number[], n: number): void {
  bytes.push((n >>> 24) & 0xff);
  bytes.push((n >>> 16) & 0xff);
  bytes.push((n >>> 8) & 0xff);
  bytes.push(n & 0xff);
}

// ── unpacking ────────────────────────────────────────────────────────────

function readUint32(buf: Buffer, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function readVarStr(
  buf: Buffer,
  offset: number
): { value: string; next: number } {
  const len = buf[offset];
  const value = buf.toString('utf8', offset + 1, offset + 1 + len);
  return { value, next: offset + 1 + len };
}

function unpackPayload(payload: Buffer): {
  scope: Scope;
  expiresAt: number; // epoch seconds
  fields: Record<string, string>;
} {
  if (payload.length < 5) throw tokenError('payload too short');

  const expiresAt = readUint32(payload, 0);
  const scopeIndex = payload[4];
  if (scopeIndex < 0 || scopeIndex >= SCOPES.length) {
    throw tokenError('unknown scope');
  }
  const scope = SCOPES[scopeIndex];

  let offset = 5;
  const fields: Record<string, string> = {};

  switch (scope) {
    case 'me': {
      const u = readVarStr(payload, offset);
      fields.userId = u.value;
      offset = u.next;
      const l = readVarStr(payload, offset);
      fields.lessonId = l.value;
      offset = l.next;
      const a = readVarStr(payload, offset);
      fields.assetId = a.value;
      break;
    }
    case 'admin': {
      const u = readVarStr(payload, offset);
      fields.userId = u.value;
      offset = u.next;
      const a = readVarStr(payload, offset);
      fields.assetId = a.value;
      break;
    }
    case 'public': {
      const c = readVarStr(payload, offset);
      fields.caseId = c.value;
      offset = c.next;
      const a = readVarStr(payload, offset);
      fields.assetId = a.value;
      break;
    }
  }

  return { scope, expiresAt, fields };
}

// ── service ─────────────────────────────────────────────────────────────

export interface PlaybackTokenService {
  signMePlaybackToken(fields: MeFields): string;
  signAdminPlaybackToken(fields: AdminFields): string;
  signPublicPlaybackToken(fields: PublicFields): string;
  verifyPlaybackToken(token: string): PlaybackTokenClaims;
}

export type PlaybackTokenClaims =
  | ({ scope: 'me'; expiresAt: number } & MeFields)
  | ({ scope: 'admin'; expiresAt: number } & AdminFields)
  | ({ scope: 'public'; expiresAt: number } & PublicFields);

/**
 * Create an injectable playback token service.
 *
 * @param secret       - The `MEDIA_PLAYBACK_SECRET` used to HMAC-sign tokens.
 * @param overrideTtlMs - Optional override for the token TTL (only for tests).
 */
export function createPlaybackTokenService(
  secret: string,
  overrideTtlMs?: number
): PlaybackTokenService {
  if (!secret.trim()) {
    throw secretError('MEDIA_PLAYBACK_SECRET must be a non-empty string');
  }

  const effectiveTtlMs = overrideTtlMs ?? PLAYBACK_TOKEN_TTL_MS;

  function sign(scope: Scope, fields: Record<string, string>): string {
    validateScopeFields(scope, fields);

    // Build payload
    const payload = packPayloadWithTtl(scope, fields, effectiveTtlMs);
    const payloadB64 = payload.toString('base64url');

    // HMAC-SHA256 signature
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(payload);
    const sigB64 = hmac.digest('base64url');

    return `${payloadB64}.${sigB64}`;
  }

  function verify(token: string): PlaybackTokenClaims {
    // Must be exactly two dot-separated parts
    const dotIdx = token.indexOf('.');
    if (dotIdx === -1 || dotIdx === 0 || dotIdx === token.length - 1) {
      throw tokenError('malformed token');
    }
    if (token.indexOf('.', dotIdx + 1) !== -1) {
      throw tokenError('malformed token');
    }

    const payloadB64 = token.slice(0, dotIdx);
    const sigB64 = token.slice(dotIdx + 1);

    // Decode payload
    let payload: Buffer;
    try {
      payload = Buffer.from(payloadB64, 'base64url');
    } catch {
      throw tokenError('invalid base64 payload');
    }

    // Verify HMAC using timing-safe comparison
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(payload);
    const expectedSig = hmac.digest();

    let providedSig: Buffer;
    try {
      providedSig = Buffer.from(sigB64, 'base64url');
    } catch {
      throw tokenError('invalid base64 signature');
    }

    if (expectedSig.length !== providedSig.length) {
      throw tokenError('signature mismatch');
    }
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) {
      throw tokenError('signature mismatch');
    }

    // Unpack payload
    const unpacked = unpackPayload(payload);

    // Check expiry
    if (unpacked.expiresAt <= Math.floor(Date.now() / 1000)) {
      throw tokenError('token expired');
    }

    return {
      scope: unpacked.scope,
      expiresAt: unpacked.expiresAt * 1000, // convert to epoch ms
      ...unpacked.fields,
    } as PlaybackTokenClaims;
  }

  return {
    signMePlaybackToken: (fields: MeFields) => sign('me', fields),
    signAdminPlaybackToken: (fields: AdminFields) => sign('admin', fields),
    signPublicPlaybackToken: (fields: PublicFields) => sign('public', fields),
    verifyPlaybackToken: verify,
  };
}

// ── internal helpers ─────────────────────────────────────────────────────

function validateScopeFields(scope: Scope, fields: Record<string, string>) {
  // Check required fields are non-empty and contain no colon (which is our
  // internal separator — colons in field values could cause ambiguity).
  for (const [key, value] of Object.entries(fields)) {
    if (!value || !value.trim()) {
      throw tokenError(`missing required field: ${key}`);
    }
    if (value.includes(':')) {
      throw tokenError(`field ${key} contains invalid character ":"`);
    }
  }
}

function packPayloadWithTtl(
  scope: Scope,
  fields: Record<string, string>,
  ttlMs: number
): Buffer {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + Math.floor(ttlMs / 1000);

  const bytes: number[] = [];
  packUint32(bytes, expiresAt);
  bytes.push(SCOPES.indexOf(scope));

  switch (scope) {
    case 'me': {
      const f = fields as unknown as MeFields;
      packVarStr(bytes, f.userId);
      packVarStr(bytes, f.lessonId);
      packVarStr(bytes, f.assetId);
      break;
    }
    case 'admin': {
      const f = fields as unknown as AdminFields;
      packVarStr(bytes, f.userId);
      packVarStr(bytes, f.assetId);
      break;
    }
    case 'public': {
      const f = fields as unknown as PublicFields;
      packVarStr(bytes, f.caseId);
      packVarStr(bytes, f.assetId);
      break;
    }
  }

  return Buffer.from(bytes);
}
