import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type RequestListener, type Server } from 'node:http';
import test from 'node:test';

/**
 * 以子进程运行 ai-hot-sync worker（main() 会 process.exit），
 * 验证抓取加固：协议白名单、2MB 响应上限、重定向限制。
 * 失败路径都在触碰数据库之前退出，因此无需 DATABASE_URL。
 * 使用异步 spawn：同步等待会阻塞本进程事件循环，导致测试内
 * 的本地 HTTP server 无法响应子进程请求。
 */
function runWorker(
  env: Record<string, string>
): Promise<{ status: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', 'src/workers/ai-hot-sync.ts'],
      {
        cwd: process.cwd(),
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ status: code, stderr });
    });
  });
}

async function withServer(
  handler: RequestListener,
  fn: (url: string) => Promise<void>
) {
  const server: Server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}`;
  try {
    await fn(url);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test(
  'AI_HOT_RSS_URL 非 http(s) 时直接失败退出',
  { timeout: 30_000 },
  async () => {
    const { status, stderr } = await runWorker({
      AI_HOT_RSS_URL: 'javascript:alert(1)',
    });
    assert.equal(status, 1);
    assert.match(stderr, /必须为 http\(s\) 地址/);
  }
);

test('feed 响应超过 2MB 上限时失败退出', { timeout: 30_000 }, async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(Buffer.alloc(2 * 1024 * 1024 + 1, 'a'));
    },
    async (baseUrl) => {
      const { status, stderr } = await runWorker({
        AI_HOT_RSS_URL: `${baseUrl}/big`,
      });
      assert.equal(status, 1);
      assert.match(stderr, /大小上限/);
    }
  );
});

test(
  'feed 重定向到非 http(s) 地址时失败退出',
  { timeout: 30_000 },
  async () => {
    await withServer(
      (req, res) => {
        if (req.url === '/redirect-js') {
          res.writeHead(302, { location: 'javascript:alert(1)' });
          res.end();
          return;
        }
        res.writeHead(404);
        res.end();
      },
      async (baseUrl) => {
        const { status, stderr } = await runWorker({
          AI_HOT_RSS_URL: `${baseUrl}/redirect-js`,
        });
        assert.equal(status, 1);
        assert.match(stderr, /重定向到非 http\(s\) 地址/);
      }
    );
  }
);

test(
  '合法 http(s) 但无可解析条目时失败退出（不写数据）',
  { timeout: 30_000 },
  async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end('<rss version="2.0"><channel><title>x</title></channel></rss>');
      },
      async (baseUrl) => {
        const { status, stderr } = await runWorker({
          AI_HOT_RSS_URL: `${baseUrl}/empty`,
        });
        assert.equal(status, 1);
        assert.match(stderr, /未解析到任何条目/);
      }
    );
  }
);

test(
  'feed 连续重定向超过 3 次上限时失败退出',
  { timeout: 30_000 },
  async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(302, { location: '/loop' });
        res.end();
      },
      async (baseUrl) => {
        const { status, stderr } = await runWorker({
          AI_HOT_RSS_URL: `${baseUrl}/loop`,
        });
        assert.equal(status, 1);
        assert.match(stderr, /重定向次数超过上限（3 次）/);
      }
    );
  }
);

test(
  'feed 响应 Content-Length 预检超 2MB 时直接失败退出',
  { timeout: 30_000 },
  async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(200, {
          'content-type': 'application/xml',
          'content-length': String(2 * 1024 * 1024 + 1),
        });
        res.end('<rss version="2.0"/>');
      },
      async (baseUrl) => {
        const { status, stderr } = await runWorker({
          AI_HOT_RSS_URL: `${baseUrl}/big-header`,
        });
        assert.equal(status, 1);
        assert.match(stderr, /大小上限/);
      }
    );
  }
);
