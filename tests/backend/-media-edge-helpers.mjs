/**
 * Shared test infrastructure for media runtime edge-case tests.
 * Provides: barrier/latch concurrency primitives, fake adapters (R2, FFmpeg,
 * FFprobe, ClamAV), and database helpers for real PostgreSQL concurrency tests.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// ─── Concurrency primitives ─────────────────────────────────────────────────

/**
 * A reusable barrier that blocks N parties until all have arrived.
 * Uses explicit resolve tracking — no random sleeps.
 */
export function createBarrier(parties) {
  let waiting = [];
  let count = 0;
  return {
    wait() {
      count++;
      if (count >= parties) {
        const resolvers = waiting;
        waiting = [];
        count = 0;
        for (const resolve of resolvers) resolve();
        return Promise.resolve();
      }
      return new Promise((resolve) => waiting.push(resolve));
    },
    get arrived() {
      return count;
    },
  };
}

/**
 * A countdown latch: blocks until count reaches zero.
 */
export function createLatch(initialCount) {
  let remaining = initialCount;
  let waiters = [];
  return {
    countDown() {
      remaining--;
      if (remaining <= 0) {
        const resolvers = waiters;
        waiters = [];
        for (const resolve of resolvers) resolve();
      }
    },
    await() {
      if (remaining <= 0) return Promise.resolve();
      return new Promise((resolve) => waiters.push(resolve));
    },
    get remaining() {
      return remaining;
    },
  };
}

// ─── Fake R2 Object Store ───────────────────────────────────────────────────

/**
 * Creates a fake R2ObjectStore that tracks all operations in memory.
 * Supports configurable failure injection.
 */
export function createFakeR2ObjectStore(options = {}) {
  const objects = new Map();
  const calls = { put: [], delete: [], head: [], read: [] };
  let putCallCount = 0;
  let deleteCallCount = 0;

  const failPutAfter = options.failPutAfter ?? Infinity;
  const failDeleteAfter = options.failDeleteAfter ?? Infinity;
  const putDelayMs = options.putDelayMs ?? 0;
  const onPut = options.onPut ?? null;
  const dropPutKeys = new Set(options.dropPutKeys ?? []);
  const onHead = options.onHead ?? null;
  const onRead = options.onRead ?? null;

  return {
    objects,
    calls,
    get putCallCount() {
      return putCallCount;
    },
    get deleteCallCount() {
      return deleteCallCount;
    },

    async putObject(input) {
      putCallCount++;
      calls.put.push({ ...input, at: Date.now() });
      if (putDelayMs > 0) await new Promise((r) => setTimeout(r, putDelayMs));
      if (putCallCount > failPutAfter) {
        throw Object.assign(new Error('R2 put failed (injected)'), {
          code: 'MEDIA_STORAGE_UNAVAILABLE',
        });
      }
      if (onPut) onPut(input, putCallCount);
      objects.set(`${input.bucketClass}:${input.key}`, {
        bucketClass: input.bucketClass,
        key: input.key,
        contentType: input.contentType,
        filePath: input.filePath,
      });
      if (dropPutKeys.has(input.key)) {
        objects.delete(`${input.bucketClass}:${input.key}`);
      }
    },

    async deleteObject(input) {
      deleteCallCount++;
      calls.delete.push({ ...input, at: Date.now() });
      if (deleteCallCount > failDeleteAfter) {
        throw Object.assign(new Error('R2 delete failed (injected)'), {
          code: 'MEDIA_STORAGE_UNAVAILABLE',
        });
      }
      objects.delete(`${input.bucketClass}:${input.key}`);
    },

    async headObject(input) {
      calls.head.push({ ...input, at: Date.now() });
      if (onHead) return Boolean(await onHead(input));
      return objects.has(`${input.bucketClass}:${input.key}`);
    },

    async readObjectText(input) {
      calls.read.push({ ...input, at: Date.now() });
      if (onRead) return onRead(input);
      const object = objects.get(`${input.bucketClass}:${input.key}`);
      if (!object?.filePath) {
        throw Object.assign(new Error('R2 object not found (injected)'), {
          code: 'MEDIA_OBJECT_NOT_FOUND',
        });
      }
      return readFile(object.filePath, 'utf8');
    },

    has(bucketClass, key) {
      return objects.has(`${bucketClass}:${key}`);
    },

    keysForBucket(bucketClass) {
      return [...objects.keys()]
        .filter((k) => k.startsWith(`${bucketClass}:`))
        .map((k) => k.slice(bucketClass.length + 1));
    },

    seed(bucketClass, key) {
      objects.set(`${bucketClass}:${key}`, { bucketClass, key });
    },

    reset() {
      objects.clear();
      calls.put.length = 0;
      calls.delete.length = 0;
      calls.head.length = 0;
      calls.read.length = 0;
      putCallCount = 0;
      deleteCallCount = 0;
    },
  };
}

// ─── Fake FFmpeg Runner ─────────────────────────────────────────────────────

/**
 * Creates a fake FFmpeg runner that writes valid HLS output on success.
 * behavior: 'success' | 'fail' | 'timeout'
 * failAfterCalls: fail after N successful calls
 */
export function createFakeFfmpegRunner(options = {}) {
  const calls = [];
  const behavior = options.behavior ?? 'success';
  const failAfterCalls = options.failAfterCalls ?? Infinity;
  const onCall = options.onCall ?? null;

  async function run(input) {
    calls.push({ ...input, at: Date.now() });
    if (onCall) onCall(input, calls.length);

    if (calls.length > failAfterCalls) {
      throw Object.assign(new Error('FFmpeg crashed (injected)'), {
        code: 'MEDIA_TRANSCODE_FAILED',
      });
    }

    switch (behavior) {
      case 'fail':
        throw Object.assign(new Error('FFmpeg segfault (injected)'), {
          code: 'MEDIA_TRANSCODE_FAILED',
        });
      case 'timeout':
        throw Object.assign(new Error('FFmpeg timeout (injected)'), {
          code: 'MEDIA_TRANSCODE_TIMEOUT',
        });
      default: {
        // Write fake HLS output to the output dir extracted from args
        const outputDir = extractOutputDirFromArgs(input.args);
        await mkdir(outputDir, { recursive: true });
        await writeFile(
          join(outputDir, 'segment-00000.ts'),
          Buffer.alloc(188, 0x47)
        );
        await writeFile(
          join(outputDir, 'segment-00001.ts'),
          Buffer.alloc(188, 0x47)
        );
        await writeFile(
          join(outputDir, 'index.m3u8'),
          '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nsegment-00000.ts\n#EXTINF:4.0,\nsegment-00001.ts\n#EXT-X-ENDLIST\n'
        );
        return;
      }
    }
  }

  return { calls, run };
}

function extractOutputDirFromArgs(args) {
  const idx = args.indexOf('-hls_segment_filename');
  if (idx !== -1 && args[idx + 1]) {
    return dirname(args[idx + 1]);
  }
  return dirname(args[args.length - 1]);
}

// ─── Fake FFprobe Inspector ─────────────────────────────────────────────────

export function createFakeFfprobeInspector(options = {}) {
  const calls = [];
  const result = options.result ?? {
    hasVideoStream: true,
    durationSeconds: 120,
    container: 'mov,mp4,m4a,3gp,3g2,mj2',
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
  };
  const shouldFail = options.shouldFail ?? false;

  return {
    calls,
    async inspect(filePath) {
      calls.push({ filePath, at: Date.now() });
      if (shouldFail) {
        throw Object.assign(new Error('FFprobe failed (injected)'), {
          code: 'MEDIA_VIDEO_STREAM_MISSING',
        });
      }
      return { ...result };
    },
  };
}

// ─── Fake ClamAV Scanner ────────────────────────────────────────────────────

export function createFakeClamAvScanner(options = {}) {
  const calls = [];
  const result = options.result ?? { status: 'clean' };
  return {
    calls,
    async scan(filePath) {
      calls.push({ filePath, at: Date.now() });
      return { ...result };
    },
  };
}

// ─── Fake Download ──────────────────────────────────────────────────────────

export function createFakeDownload(options = {}) {
  const calls = [];
  const shouldFail = options.shouldFail ?? false;
  const failAfterCalls = options.failAfterCalls ?? Infinity;
  const defaultSizeBytes = options.sizeBytes ?? 1024;

  async function download(input) {
    calls.push({ ...input, at: Date.now() });
    if (shouldFail || calls.length > failAfterCalls) {
      throw Object.assign(new Error('R2 download failed (injected)'), {
        code: 'MEDIA_STORAGE_UNAVAILABLE',
      });
    }
    await mkdir(dirname(input.filePath), { recursive: true });
    // Minimal ftyp box for video/mp4 magic bytes. Match the claimed source
    // size so the worker can exercise the post-download size invariant.
    const ftyp = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
    ]);
    const body = Buffer.alloc(input.expectedSizeBytes ?? defaultSizeBytes);
    ftyp.copy(body);
    await writeFile(input.filePath, body);
  }

  return { calls, download };
}

// ─── Test ID helpers ────────────────────────────────────────────────────────

export function testActorId() {
  const actorId = process.env.BACKEND_TEST_ACTOR_ID?.trim();
  if (!actorId) {
    throw new Error(
      'BACKEND_TEST_ACTOR_ID must be provided explicitly by the backend test runner'
    );
  }
  return actorId;
}

export function testIdempotencyKey() {
  return `idem-${randomUUID()}`;
}

export function testRequestHash(content = 'test-content') {
  return createHash('sha256').update(content).digest('hex');
}

// ─── Barrier-synchronized concurrent execution ──────────────────────────────

/**
 * Run N async functions that all start at the same instant (barrier-synced).
 * Returns all results (or errors) in order.
 */
export async function runConcurrent(count, fn) {
  const barrier = createBarrier(count);
  const tasks = Array.from({ length: count }, (_, i) =>
    (async () => {
      await barrier.wait();
      return fn(i);
    })()
  );
  return Promise.allSettled(tasks);
}
