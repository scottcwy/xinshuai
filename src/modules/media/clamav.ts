import { statSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';

import { envConfigs } from '@/config';

import type { ClamAvScanner, MalwareScanResult } from './validation';

export const MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS = 30 * 1000;

// 大文件扫描预算：以保守速率估算耗时并加余量，避免整次扫描被固定短超时杀死。
// 宽松配置：最小预算 30s，估算按 2MB/s（生产实测 297MB 在 10MB/s+60s 预算下
// 仍偶发超时，实际吞吐可被并发拖到 <3.3MB/s），余量 120s，安全上限 60min
// （覆盖 5GB 视频：5GB / 2MB/s ≈ 43min + 余量 < 60min，见 media-upload-limits-v2）。
export const MEDIA_CLAMAV_SCAN_RATE_BYTES_PER_SEC = 2 * 1024 * 1024;
export const MEDIA_CLAMAV_SCAN_BUDGET_MARGIN_MS = 120 * 1000;
export const MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS = 60 * 60 * 1000;

export function computeClamAvScanTimeoutMs(
  fileSizeBytes: number | null | undefined,
  baseMs = MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS
): number {
  const size =
    typeof fileSizeBytes === 'number' &&
    Number.isFinite(fileSizeBytes) &&
    fileSizeBytes > 0
      ? fileSizeBytes
      : 0;
  if (size <= 0) return baseMs;
  const estimatedMs = Math.ceil(
    (size / MEDIA_CLAMAV_SCAN_RATE_BYTES_PER_SEC) * 1000
  );
  // 小文件：基础预算足够，不加余量（宽松下限）。
  if (estimatedMs <= baseMs) return baseMs;
  const budget = estimatedMs + MEDIA_CLAMAV_SCAN_BUDGET_MARGIN_MS;
  return Math.min(budget, MEDIA_CLAMAV_SCAN_BUDGET_CAP_MS);
}

type ClamAvFileScannerConfig = {
  host: string;
  port: number;
  timeoutMs?: number;
};

type WorkerScanError = Error & { code?: string };

function workerScanError(code: string, message: string): WorkerScanError {
  const error = new Error(message) as WorkerScanError;
  error.code = code;
  return error;
}

function parseResponse(response: string): MalwareScanResult | null {
  const normalized = response
    .replaceAll('\0', '')
    .replaceAll(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;
  if (normalized.includes('FOUND')) {
    return {
      status: 'infected',
      signature: normalized.match(/:\s*(.+?)\s+FOUND(?:\s|$)/)?.[1],
    };
  }
  if (normalized === 'OK' || /(^|:\s)OK(?:$|\s)/.test(normalized)) {
    return { status: 'clean' };
  }
  if (normalized.includes('ERROR')) return { status: 'error' };
  return null;
}

function assertSafeFilePath(filePath: string) {
  if (
    !filePath.trim() ||
    filePath.includes('\0') ||
    filePath.includes('\n') ||
    filePath.includes('\r')
  ) {
    throw workerScanError('MEDIA_SCAN_UNAVAILABLE', '媒体临时文件路径无效');
  }
}

function connectToClamAv(input: {
  host: string;
  port: number;
  timeoutMs: number;
  signal?: AbortSignal;
}) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = createConnection({ host: input.host, port: input.port });
    let settled = false;
    let abortListener: (() => void) | undefined;
    const finish = (handler: () => void) => {
      if (settled) return;
      settled = true;
      if (abortListener)
        input.signal?.removeEventListener('abort', abortListener);
      handler();
    };
    const fail = (error: Error) => finish(() => reject(error));
    socket.once('connect', () => finish(() => resolve(socket)));
    socket.once('error', fail);
    socket.once('close', () =>
      fail(new Error('ClamAV connection closed before connect'))
    );
    socket.once('timeout', () => fail(new Error('ClamAV scan timeout')));
    socket.setTimeout(input.timeoutMs);
    abortListener = () => {
      fail(workerScanError('MEDIA_WORKER_TIMEOUT', '媒体任务超时'));
      socket.destroy();
    };
    if (input.signal?.aborted) {
      abortListener();
      return;
    }
    input.signal?.addEventListener('abort', abortListener, { once: true });
  });
}

function scanSocket(input: {
  socket: Socket;
  filePath: string;
  signal?: AbortSignal;
  timeoutMs: number;
}) {
  return new Promise<MalwareScanResult>((resolve, reject) => {
    const { socket } = input;
    let response = '';
    let settled = false;
    let abortListener: (() => void) | undefined;

    const finish = (handler: () => void) => {
      if (settled) return;
      settled = true;
      if (abortListener)
        input.signal?.removeEventListener('abort', abortListener);
      handler();
    };
    const resolveResponse = (value: MalwareScanResult) =>
      finish(() => resolve(value));
    const rejectResponse = (error: Error) => finish(() => reject(error));
    const inspectResponse = () => {
      const parsed = parseResponse(response);
      if (parsed) resolveResponse(parsed);
    };

    socket.on('data', (chunk: Buffer) => {
      response = `${response}${chunk.toString('utf8')}`.slice(-4000);
      inspectResponse();
    });
    socket.once('end', () => {
      const parsed = parseResponse(response);
      if (parsed) resolveResponse(parsed);
      else rejectResponse(new Error('ClamAV closed before returning a result'));
    });
    socket.once('close', () => {
      if (!settled) {
        rejectResponse(
          new Error('ClamAV connection closed before returning a result')
        );
      }
    });
    socket.once('error', rejectResponse);
    socket.once('timeout', () =>
      rejectResponse(new Error('ClamAV scan timeout'))
    );
    socket.setTimeout(input.timeoutMs);

    abortListener = () => {
      rejectResponse(workerScanError('MEDIA_WORKER_TIMEOUT', '媒体任务超时'));
      socket.destroy();
    };
    if (input.signal?.aborted) {
      abortListener();
      return;
    }
    input.signal?.addEventListener('abort', abortListener, { once: true });

    try {
      socket.write(`SCAN ${input.filePath}\n`, (error) => {
        if (error) rejectResponse(error);
      });
    } catch (error) {
      rejectResponse(
        error instanceof Error ? error : new Error('ClamAV scan failed')
      );
    }
  });
}

export function createClamAvFileScanner(
  config?: Partial<ClamAvFileScannerConfig>
): ClamAvScanner {
  return {
    async scan(filePath, signal) {
      const host = config?.host ?? envConfigs.media_clamav_host.trim();
      const port =
        config?.port ?? Number.parseInt(envConfigs.media_clamav_port, 10);
      const baseTimeoutMs =
        config?.timeoutMs ?? MEDIA_CLAMAV_FILE_SCAN_TIMEOUT_MS;

      try {
        assertSafeFilePath(filePath);
        if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
          return { status: 'unavailable' };
        }
        let fileSizeBytes: number | null = null;
        try {
          fileSizeBytes = statSync(filePath).size;
        } catch {
          // 文件不可 stat 时退回基础预算，不阻断扫描。
        }
        const timeoutMs = computeClamAvScanTimeoutMs(
          fileSizeBytes,
          baseTimeoutMs
        );
        if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
          return { status: 'unavailable' };
        }
        if (signal?.aborted) {
          throw workerScanError('MEDIA_WORKER_TIMEOUT', '媒体任务超时');
        }
        const socket = await connectToClamAv({
          host,
          port,
          timeoutMs,
          signal,
        });
        try {
          return await scanSocket({ socket, filePath, signal, timeoutMs });
        } finally {
          socket.destroy();
        }
      } catch (error) {
        if ((error as WorkerScanError)?.code === 'MEDIA_WORKER_TIMEOUT') {
          throw error;
        }
        return { status: 'unavailable' };
      }
    },
  };
}

export function assertWorkerClamAvClean(result: MalwareScanResult) {
  if (result.status === 'clean') return;
  if (result.status === 'infected') {
    throw workerScanError(
      'MEDIA_INFECTED',
      result.signature
        ? `ClamAV 检测到 ${result.signature}`
        : 'ClamAV 检测到恶意文件'
    );
  }
  throw workerScanError('MEDIA_SCAN_UNAVAILABLE', 'ClamAV 不可用或扫描失败');
}
