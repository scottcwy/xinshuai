import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { createClamAvFileScanner } from '../../src/modules/media/clamav.ts';

let server;
let port;
let tempDir;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'clamav-file-test-'));
  server = createServer((socket) => {
    let request = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      request = Buffer.concat([request, chunk]);
      if (!request.includes(0x0a)) return;

      const command = request.toString('utf8').trimEnd();
      assert.match(command, /^SCAN \/.*\/sample\.mp4$/);
      socket.end(`${command.slice(5)}: OK\n`);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  await rm(tempDir, { recursive: true, force: true });
});

test('worker scanner sends a local file path without INSTREAM bytes', async () => {
  const filePath = join(tempDir, 'sample.mp4');
  await writeFile(filePath, 'video bytes must stay local');

  const scanner = createClamAvFileScanner({ host: '127.0.0.1', port });

  assert.deepEqual(await scanner.scan(filePath), { status: 'clean' });
});

test('worker scanner converts EPIPE and closed connections to unavailable', async () => {
  const brokenServer = createServer((socket) => socket.destroy());
  await new Promise((resolve) => brokenServer.listen(0, '127.0.0.1', resolve));
  const brokenPort = brokenServer.address().port;

  try {
    const scanner = createClamAvFileScanner({
      host: '127.0.0.1',
      port: brokenPort,
    });
    assert.deepEqual(await scanner.scan(join(tempDir, 'sample.mp4')), {
      status: 'unavailable',
    });
  } finally {
    await new Promise((resolve, reject) =>
      brokenServer.close((error) => (error ? reject(error) : resolve()))
    );
  }
});
