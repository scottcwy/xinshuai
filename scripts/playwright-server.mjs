import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { extname, resolve } from 'node:path';

const objectPort = Number(process.env.PLAYWRIGHT_MEDIA_PORT || 4174);
const clamAvPort = Number(process.env.MEDIA_CLAMAV_PORT || 3310);
const privateBucket = process.env.R2_PRIVATE_BUCKET || 'playwright-private';
const mediaRoot = resolve(
  process.env.PLAYWRIGHT_MEDIA_ROOT || 'data/playwright-media'
);
// E2E ready 视频种子对象（scripts/prepare-playwright-seed.mts 写入），
// 在清空媒体根目录后拷贝回测试桶，供媒体就绪校验读取。
const mediaSeedRoot = resolve(
  process.env.PLAYWRIGHT_MEDIA_SEED_ROOT || 'data/playwright-media-seed'
);

const contentTypes = {
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function objectPath(requestUrl) {
  const url = new URL(requestUrl || '/', 'http://127.0.0.1');
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));
  if (segments[0] !== privateBucket || segments.length < 2) {
    throw new Error('object path is outside the test bucket');
  }
  if (
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error('object path contains an unsafe segment');
  }
  const bucketRoot = resolve(mediaRoot, privateBucket);
  const filePath = resolve(bucketRoot, ...segments.slice(1));
  if (filePath !== bucketRoot && !filePath.startsWith(`${bucketRoot}/`)) {
    throw new Error('object path escapes the test bucket');
  }
  return { filePath, url };
}

async function readRequestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function sendError(response, statusCode) {
  response.statusCode = statusCode;
  response.end();
}

const objectServer = createHttpServer(async (request, response) => {
  let target;
  try {
    target = objectPath(request.url);
  } catch {
    sendError(response, 400);
    return;
  }

  try {
    if (request.method === 'PUT') {
      await mkdir(resolve(target.filePath, '..'), { recursive: true });
      await writeFile(target.filePath, await readRequestBody(request));
      response.statusCode = 200;
      response.end();
      return;
    }

    if (request.method === 'DELETE') {
      await rm(target.filePath, { force: true });
      response.statusCode = 204;
      response.end();
      return;
    }

    const file = await readFile(target.filePath);
    response.setHeader(
      'Content-Type',
      contentTypes[extname(target.filePath).toLowerCase()] ||
        'application/octet-stream'
    );
    response.setHeader('Content-Length', String(file.length));
    const disposition = target.url.searchParams.get(
      'response-content-disposition'
    );
    if (disposition) response.setHeader('Content-Disposition', disposition);
    response.statusCode = 200;
    if (request.method === 'HEAD') {
      response.end();
    } else if (request.method === 'GET') {
      response.end(file);
    } else {
      sendError(response, 405);
    }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      sendError(response, 404);
      return;
    }
    sendError(response, 500);
  }
});

const clamAvServer = createNetServer((socket) => {
  const command = Buffer.from('zINSTREAM\0');
  let buffer = Buffer.alloc(0);
  let commandRead = false;
  let responded = false;

  const consume = () => {
    if (responded) return;
    if (!commandRead) {
      if (buffer.length < command.length) return;
      if (!buffer.subarray(0, command.length).equals(command)) {
        socket.destroy();
        return;
      }
      buffer = buffer.subarray(command.length);
      commandRead = true;
    }

    while (buffer.length >= 4) {
      const size = buffer.readUInt32BE(0);
      if (size === 0) {
        responded = true;
        socket.end(Buffer.from('stream: OK\0'));
        return;
      }
      if (buffer.length < size + 4) return;
      buffer = buffer.subarray(size + 4);
    }
  };

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    consume();
  });
  socket.on('error', () => undefined);
});

function listen(server, port) {
  return new Promise((resolvePromise, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolvePromise();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

function close(server) {
  return new Promise((resolvePromise) => {
    if (!server.listening) {
      resolvePromise();
      return;
    }
    server.close(() => resolvePromise());
    server.closeAllConnections?.();
  });
}

await rm(mediaRoot, { recursive: true, force: true });
await mkdir(mediaRoot, { recursive: true });
if (existsSync(mediaSeedRoot)) {
  await cp(mediaSeedRoot, mediaRoot, { recursive: true });
}
await listen(objectServer, objectPort);
await listen(clamAvServer, clamAvPort);

const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: process.env,
  stdio: 'inherit',
});
let stopping = false;

async function shutdown(exitCode) {
  if (stopping) return;
  stopping = true;
  await Promise.all([close(objectServer), close(clamAvServer)]);
  process.exit(exitCode);
}

process.on('SIGINT', () => app.kill('SIGINT'));
process.on('SIGTERM', () => app.kill('SIGTERM'));
app.on('error', () => void shutdown(1));
app.on('exit', (code) => void shutdown(typeof code === 'number' ? code : 1));
