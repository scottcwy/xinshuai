import crypto from 'node:crypto';

export const BASE_URL = (
  process.env.EDGE_TEST_BASE_URL ||
  process.env.SMOKE_BASE_URL ||
  ''
).replace(/\/$/, '');
export const ORIGIN = BASE_URL ? new URL(BASE_URL).origin : '';

export function requireEnv(name) {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error('[edge-shared] ' + name + ' is required');
  return value;
}

export function skipIfNoServer(t) {
  if (!BASE_URL) {
    t.skip('EDGE_TEST_BASE_URL / SMOKE_BASE_URL not set');
    return true;
  }
  return false;
}

const NS = 'edge';
export function edgeId(label) {
  const hash = crypto
    .createHash('sha256')
    .update(NS + ':' + label)
    .digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    '8' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-');
}
export const RUN_ID = crypto.randomBytes(4).toString('hex');
export function runId(label) {
  return edgeId(RUN_ID + ':' + label);
}

export function cookieHeader(response) {
  const values =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie') || ''];
  return values
    .map((v) => v.split(';', 1)[0].trim())
    .filter(Boolean)
    .join('; ');
}

export async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('accept', 'application/json');
  if (options.cookie) headers.set('cookie', options.cookie);
  if (options.body && !headers.has('content-type'))
    headers.set('content-type', 'application/json');
  if (options.origin !== undefined) {
    if (options.origin) headers.set('origin', options.origin);
  } else {
    headers.set('origin', ORIGIN);
  }
  return fetch(BASE_URL + path, {
    method: options.method || 'GET',
    headers,
    body: options.body,
    credentials: 'include',
    redirect: 'manual',
  });
}

export async function readBody(response) {
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {}
  }
  return { text, json };
}

export async function api(path, options = {}) {
  const response = await request(path, options);
  const body = await readBody(response);
  return { status: response.status, response, ...body };
}

export async function signIn(email, password) {
  const result = await api('/api/auth/sign-in/email', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (result.status !== 200)
    throw new Error(
      'sign-in failed for ' +
        email +
        ': HTTP ' +
        result.status +
        ' ' +
        result.text
    );
  return cookieHeader(result.response);
}

export class Barrier {
  #count;
  #waiting = [];
  #released = false;
  constructor(count) {
    this.#count = count;
  }
  wait() {
    if (this.#released) return Promise.resolve();
    return new Promise((resolve) => {
      this.#waiting.push(resolve);
      if (this.#waiting.length >= this.#count) {
        this.#released = true;
        for (const r of this.#waiting) r();
        this.#waiting = [];
      }
    });
  }
}

export class Latch {
  #count;
  #waiting = [];
  constructor(count) {
    this.#count = count;
  }
  countDown() {
    this.#count--;
    if (this.#count <= 0) {
      for (const r of this.#waiting) r();
      this.#waiting = [];
    }
  }
  wait() {
    if (this.#count <= 0) return Promise.resolve();
    return new Promise((resolve) => this.#waiting.push(resolve));
  }
}

export async function concurrentAll(fns) {
  const barrier = new Barrier(fns.length);
  const results = await Promise.allSettled(
    fns.map(async (fn) => {
      await barrier.wait();
      return fn();
    })
  );
  return results.map((r) =>
    r.status === 'fulfilled'
      ? { ok: true, value: r.value }
      : { ok: false, error: r.reason }
  );
}

export function assertStatus(result, expected, label) {
  if (result.status !== expected) {
    const code = result.json?.code ? ' code=' + result.json.code : '';
    throw new Error(
      '[' +
        label +
        '] expected HTTP ' +
        expected +
        ', got ' +
        result.status +
        code +
        ' — ' +
        (result.text || '').slice(0, 300)
    );
  }
  return result;
}

export function assertEnvelope(result, label) {
  if (
    !result.json ||
    typeof result.json !== 'object' ||
    !('code' in result.json)
  )
    throw new Error(
      '[' +
        label +
        '] not a valid envelope: ' +
        (result.text || '').slice(0, 200)
    );
  return result.json;
}

export function assertErrorEnvelope(result, expectedStatus, label) {
  assertStatus(result, expectedStatus, label);
  const env = assertEnvelope(result, label);
  if (typeof env.code !== 'string')
    throw new Error('[' + label + '] error code should be string');
  return env;
}

export function assertSuccessEnvelope(result, label, allowCreated = false) {
  assertStatus(
    result,
    allowCreated && result.status === 201 ? 201 : 200,
    label
  );
  const env = assertEnvelope(result, label);
  if (env.code !== 0 || env.message !== 'ok')
    throw new Error('[' + label + '] expected success, got code=' + env.code);
  return env;
}

export function assertNoLeak(result, label) {
  const text = result.text || '';
  for (const p of [
    'sourceKey',
    'manifestKey',
    'private-business/',
    'R2_',
    'SECRET_KEY',
  ]) {
    if (text.includes(p))
      throw new Error('[' + label + '] leaks "' + p + '" in error response');
  }
  if (
    result.status >= 400 &&
    result.json?.data !== null &&
    result.json?.data !== undefined
  )
    throw new Error(
      '[' + label + '] error response should not contain data payload'
    );
}

let _db = null;
let _schema = null;
export async function getDb() {
  if (_db) return _db;
  const { db } = await import('../../src/core/db/index.ts');
  _db = db();
  return _db;
}
export async function getSchema() {
  if (_schema) return _schema;
  _schema = await import('../../src/config/db/schema.ts');
  return _schema;
}
