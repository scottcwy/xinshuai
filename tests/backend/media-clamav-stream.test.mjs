import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { createClamAvScanner } from '../../src/modules/media/upload-service.ts';

let server;
let port;
let tempDir;

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'clamav-stream-test-'));
  server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let commandRead = false;
    const chunks = [];

    socket.on('data', (data) => {
      buffer = Buffer.concat([buffer, data]);

      if (!commandRead) {
        const terminator = buffer.indexOf(0);
        if (terminator === -1) return;
        assert.equal(buffer.subarray(0, terminator).toString(), 'zINSTREAM');
        buffer = buffer.subarray(terminator + 1);
        commandRead = true;
      }

      while (buffer.length >= 4) {
        const size = buffer.readUInt32BE(0);
        if (buffer.length < 4 + size) return;
        buffer = buffer.subarray(4);
        if (size === 0) {
          assert.equal(Buffer.concat(chunks).toString(), 'clean upload');
          socket.end('stream: OK\0');
          return;
        }
        chunks.push(buffer.subarray(0, size));
        buffer = buffer.subarray(size);
      }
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

test('streams the upload bytes to a remote ClamAV daemon', async () => {
  const filePath = join(tempDir, 'upload.bin');
  await writeFile(filePath, 'clean upload');

  const scanner = createClamAvScanner({ host: '127.0.0.1', port });

  assert.deepEqual(await scanner.scan(filePath), { status: 'clean' });
});
