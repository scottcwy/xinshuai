/**
 * Concurrency test helpers: barrier/latch primitives and isolated DB fixtures.
 * Requires: DATABASE_URL env pointing to a real PostgreSQL instance.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

// ── Barrier / Latch ──────────────────────────────────────────────────────────

export class Barrier {
  #count;
  #waiting = 0;
  #resolve = null;
  #promise = null;
  #generation = 0;

  constructor(count) {
    this.#count = count;
    this.#reset();
  }

  #reset() {
    this.#waiting = 0;
    this.#generation++;
    this.#promise = new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  async wait() {
    const gen = this.#generation;
    const promise = this.#promise;
    this.#waiting++;
    if (this.#waiting >= this.#count) {
      this.#resolve();
      this.#reset();
    }
    if (gen !== this.#generation) return;
    await promise;
  }
}

export class Latch {
  #remaining;
  #resolve;
  #promise;

  constructor(count = 1) {
    this.#remaining = count;
    this.#promise = new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  countDown() {
    this.#remaining--;
    if (this.#remaining <= 0) this.#resolve();
  }

  async wait() {
    await this.#promise;
  }
}

// ── Database helpers ─────────────────────────────────────────────────────────

const TEST_SCHEMA_PREFIX = 'edge_test_';

export function getTestDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL must be set for concurrency tests (real PostgreSQL required)'
    );
  }
  return url;
}

export function assertDedicatedDatabaseTestRuntime() {
  const missing = ['DATABASE_URL', 'BACKEND_TEST_ACTOR_ID'].filter(
    (name) => !process.env[name]?.trim()
  );
  if (process.env.DATABASE_PROVIDER !== 'postgres' || missing.length > 0) {
    throw new Error(
      'Database concurrency tests must run through pnpm test:backend with the dedicated PostgreSQL test database'
    );
  }
}

export function createTestClient() {
  const url = getTestDatabaseUrl();
  return postgres(url, {
    prepare: false,
    max: 10,
    idle_timeout: 30,
    connect_timeout: 10,
  });
}

export async function createIsolatedSchema(client) {
  const schemaName = `${TEST_SCHEMA_PREFIX}${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  await client.unsafe(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
  return schemaName;
}

export async function dropTestSchema(client, schemaName) {
  if (!schemaName.startsWith(TEST_SCHEMA_PREFIX)) {
    throw new Error(`Refusing to drop non-test schema: ${schemaName}`);
  }
  await client.unsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
}

/**
 * Runs N concurrent operations with a barrier for true simultaneity.
 * Returns array of { status: 'fulfilled'|'rejected', value/reason }.
 */
export async function runConcurrent(count, fn) {
  const barrier = new Barrier(count);
  const tasks = Array.from({ length: count }, (_, i) =>
    (async () => {
      await barrier.wait();
      return fn(i);
    })()
      .then((value) => ({ status: 'fulfilled', value }))
      .catch((reason) => ({ status: 'rejected', reason }))
  );
  return Promise.all(tasks);
}

export function errorCode(result) {
  if (result.status === 'fulfilled') return null;
  return result.reason?.code || 'UNKNOWN';
}

export function summarize(results) {
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  return { fulfilled, rejected, total: results.length };
}
