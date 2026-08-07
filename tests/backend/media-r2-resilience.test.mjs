import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

// Keep each single-request timeout short so the bounded retry loop finishes
// quickly. r2.ts reads this at module load; node:test runs each file in its
// own process, so it cannot leak into other test files.
process.env.R2_REQUEST_TIMEOUT_MS = '150';

const r2 = await import('../../src/modules/media/r2.ts');
const { envConfigs } = await import('../../src/config/index.ts');

const ORIGINAL_CONFIG = {
  bucket: envConfigs.r2_private_bucket,
  endpoint: envConfigs.r2_private_endpoint,
  accessKey: envConfigs.r2_private_access_key,
  secretKey: envConfigs.r2_private_secret_key,
};

function pointAt(port) {
  Object.assign(envConfigs, {
    r2_private_bucket: 'resilience-test-bucket',
    r2_private_endpoint: `http://127.0.0.1:${port}`,
    r2_private_access_key: 'resilience-test-access',
    r2_private_secret_key: 'resilience-test-secret',
  });
}

function restoreConfig() {
  Object.assign(envConfigs, {
    r2_private_bucket: ORIGINAL_CONFIG.bucket,
    r2_private_endpoint: ORIGINAL_CONFIG.endpoint,
    r2_private_access_key: ORIGINAL_CONFIG.accessKey,
    r2_private_secret_key: ORIGINAL_CONFIG.secretKey,
  });
}

function key() {
  return 'media/source/asset/original.mp4';
}

function startHttpServer(handler) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.method);
    handler(request, response, requests.length);
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ server, requests }))
  );
}

function closeHttpServer(server) {
  return new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

async function closeTcpServer(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

const servers = [];
after(async () => {
  restoreConfig();
  await Promise.all(servers.map((entry) => closeHttpServer(entry.server)));
});

test('HEAD times out with a bounded per-request budget and no URL leak', async () => {
  const { server, requests } = await startHttpServer(() => {
    // Never respond: forces the per-request timeout on every attempt.
  });
  servers.push({ server });
  pointAt(server.address().port);

  await assert.rejects(
    r2.headR2Object({ bucketClass: 'private-business', key: key() }),
    (error) => {
      assert.equal(error.code, 'MEDIA_STORAGE_UNAVAILABLE');
      assert.match(error.message, /R2 对象确认失败/);
      assert.match(error.message, /TimeoutError|系统错误/);
      assert.doesNotMatch(error.message, /127\.0\.0\.1/);
      assert.doesNotMatch(error.message, /resilience-test-(access|secret)/);
      return true;
    }
  );
  assert.equal(
    requests.length,
    3,
    'timeout should retry with bounded attempts'
  );
});

test('HEAD retries 5xx with exponential backoff and succeeds', async () => {
  const { server, requests } = await startHttpServer(
    (_req, response, attempt) => {
      if (attempt < 3) {
        response.writeHead(503);
        response.end();
        return;
      }
      response.writeHead(200, { 'content-length': '4' });
      response.end('data');
    }
  );
  servers.push({ server });
  pointAt(server.address().port);

  const head = await r2.headR2Object({
    bucketClass: 'private-business',
    key: key(),
  });
  assert.equal(head.exists, true);
  assert.equal(head.sizeBytes, 4);
  assert.equal(requests.length, 3, 'two 5xx failures should retry twice');
});

test('HEAD gives up after bounded 5xx attempts', async () => {
  const { server, requests } = await startHttpServer((_req, response) => {
    response.writeHead(503);
    response.end();
  });
  servers.push({ server });
  pointAt(server.address().port);

  await assert.rejects(
    r2.headR2Object({ bucketClass: 'private-business', key: key() }),
    (error) => {
      assert.equal(error.code, 'MEDIA_STORAGE_UNAVAILABLE');
      assert.match(error.message, /HTTP 503/);
      return true;
    }
  );
  assert.equal(requests.length, 3, 'retries must be bounded');
});

test('HEAD retries connection resets and succeeds', async () => {
  let connections = 0;
  const server = createTcpServer((socket) => {
    connections += 1;
    if (connections <= 2) {
      socket.destroy();
      return;
    }
    socket.end(
      'HTTP/1.1 200 OK\r\ncontent-length: 4\r\ncontent-type: video/mp4\r\n\r\ndata'
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push({ server });
  pointAt(server.address().port);

  const head = await r2.headR2Object({
    bucketClass: 'private-business',
    key: key(),
  });
  assert.equal(head.exists, true);
  assert.equal(head.sizeBytes, 4);
  assert.equal(connections, 3, 'connection resets should retry twice');
});

test('403 never retries and reports permission/signature failure', async () => {
  const { server, requests } = await startHttpServer((_req, response) => {
    response.writeHead(403);
    response.end();
  });
  servers.push({ server });
  pointAt(server.address().port);

  await assert.rejects(
    r2.headR2Object({ bucketClass: 'private-business', key: key() }),
    (error) => {
      assert.equal(error.code, 'COS_UPLOAD_FORBIDDEN');
      assert.doesNotMatch(error.message, /127\.0\.0\.1/);
      return true;
    }
  );
  assert.equal(requests.length, 1, '403 must fail immediately');
});

test('404 never retries and is reported as a missing object', async () => {
  const { server, requests } = await startHttpServer((_req, response) => {
    response.writeHead(404);
    response.end();
  });
  servers.push({ server });
  pointAt(server.address().port);

  const head = await r2.headR2Object({
    bucketClass: 'private-business',
    key: key(),
  });
  assert.equal(head.exists, false);
  assert.equal(requests.length, 1, '404 must fail immediately');

  await assert.rejects(
    r2.readR2ObjectText({ bucketClass: 'private-business', key: key() }),
    (error) => error.code === 'MEDIA_OBJECT_NOT_FOUND'
  );
  assert.equal(requests.length, 2, 'read 404 must fail immediately');
});

test('PUT retries 5xx and succeeds', async () => {
  const { server, requests } = await startHttpServer(
    (_req, response, attempt) => {
      if (attempt < 3) {
        response.writeHead(503);
        response.end();
        return;
      }
      response.writeHead(200);
      response.end();
    }
  );
  servers.push({ server });
  pointAt(server.address().port);
  const tempDir = await mkdtemp(join(tmpdir(), 'r2-resilience-put-'));
  const filePath = join(tempDir, 'payload.bin');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(filePath, 'payload');

  try {
    await r2.r2ObjectStore.putObject({
      bucketClass: 'private-business',
      key: key(),
      filePath,
      contentType: 'video/mp4',
    });
    assert.equal(requests.length, 3, 'PUT should retry two 5xx failures');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('DELETE retries 5xx and succeeds', async () => {
  const { server, requests } = await startHttpServer(
    (_req, response, attempt) => {
      if (attempt < 3) {
        response.writeHead(503);
        response.end();
        return;
      }
      response.writeHead(204);
      response.end();
    }
  );
  servers.push({ server });
  pointAt(server.address().port);

  await r2.r2ObjectStore.deleteObject({
    bucketClass: 'private-business',
    key: key(),
  });
  assert.equal(requests.length, 3, 'DELETE should retry two 5xx failures');
});

test('download retries a connection reset mid-body and verifies content', async () => {
  const { server, requests } = await startHttpServer(
    (_req, response, attempt) => {
      if (attempt === 1) {
        response.writeHead(200, { 'content-length': '4' });
        response.write('da');
        response.socket.destroy();
        return;
      }
      response.writeHead(200, { 'content-length': '4' });
      response.end('data');
    }
  );
  servers.push({ server });
  pointAt(server.address().port);
  const tempDir = await mkdtemp(join(tmpdir(), 'r2-resilience-download-'));
  const filePath = join(tempDir, 'source.bin');

  try {
    await r2.downloadR2Object({
      bucketClass: 'private-business',
      key: key(),
      filePath,
      expectedSizeBytes: 4,
    });
    assert.equal(await readFile(filePath, 'utf8'), 'data');
    assert.equal(requests.length, 2, 'download should retry a mid-body reset');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('download size mismatch fails immediately without retry', async () => {
  const { server, requests } = await startHttpServer((_req, response) => {
    response.writeHead(200, { 'content-length': '4' });
    response.end('data');
  });
  servers.push({ server });
  pointAt(server.address().port);
  const tempDir = await mkdtemp(join(tmpdir(), 'r2-resilience-size-'));
  const filePath = join(tempDir, 'source.bin');

  try {
    await assert.rejects(
      r2.downloadR2Object({
        bucketClass: 'private-business',
        key: key(),
        filePath,
        expectedSizeBytes: 3,
      }),
      (error) => error.code === 'MEDIA_SOURCE_SIZE_MISMATCH'
    );
    assert.equal(requests.length, 1, 'size mismatch must fail immediately');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('user cancellation aborts HEAD immediately without retry', async () => {
  const { server, requests } = await startHttpServer(() => {
    // Never respond.
  });
  servers.push({ server });
  pointAt(server.address().port);
  const controller = new AbortController();

  const started = Date.now();
  const pending = r2.headR2Object({
    bucketClass: 'private-business',
    key: key(),
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(new Error('user cancelled')), 30);
  await assert.rejects(pending, (error) => error.message === 'user cancelled');
  assert.ok(
    Date.now() - started < 1000,
    'cancellation must not wait for timeout'
  );
  assert.equal(requests.length, 1, 'cancelled request must not be retried');
});

test('user cancellation aborts download mid-body', async () => {
  const { server, requests } = await startHttpServer((_req, response) => {
    response.writeHead(200, { 'content-length': '1000' });
    response.write('partial');
  });
  servers.push({ server });
  pointAt(server.address().port);
  const tempDir = await mkdtemp(join(tmpdir(), 'r2-resilience-cancel-'));
  const filePath = join(tempDir, 'source.bin');
  const controller = new AbortController();

  try {
    const pending = r2.downloadR2Object({
      bucketClass: 'private-business',
      key: key(),
      filePath,
      expectedSizeBytes: 1000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(new Error('user cancelled')), 60);
    await assert.rejects(
      pending,
      (error) => error.message === 'user cancelled'
    );
    assert.equal(requests.length, 1, 'cancelled download must not be retried');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('network failure keeps a safe stage + system-code summary', async () => {
  // A closed port produces ECONNREFUSED without any server involvement.
  const probe = createTcpServer(() => {});
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await closeTcpServer(probe);
  pointAt(port);

  await assert.rejects(
    r2.headR2Object({ bucketClass: 'private-business', key: key() }),
    (error) => {
      assert.equal(error.code, 'MEDIA_STORAGE_UNAVAILABLE');
      assert.match(error.message, /R2 对象确认失败/);
      assert.match(error.message, /ECONNREFUSED/);
      assert.doesNotMatch(error.message, /127\.0\.0\.1/);
      assert.doesNotMatch(error.message, /resilience-test-(access|secret)/);
      return true;
    }
  );
});

test('read retries 5xx and returns the body', async () => {
  const { server, requests } = await startHttpServer(
    (_req, response, attempt) => {
      if (attempt < 3) {
        response.writeHead(503);
        response.end();
        return;
      }
      response.writeHead(200, {
        'content-type': 'application/vnd.apple.mpegurl',
      });
      response.end('#EXTM3U\nsegment-00000.ts');
    }
  );
  servers.push({ server });
  pointAt(server.address().port);

  const text = await r2.readR2ObjectText({
    bucketClass: 'private-business',
    key: key(),
  });
  assert.equal(text, '#EXTM3U\nsegment-00000.ts');
  assert.equal(requests.length, 3, 'read should retry two 5xx failures');
});
