import { pathToFileURL } from 'node:url';

import { closeDb } from '@/core/db';
import { validateProductionCosDirectUploadConfig } from '@/config/cos-direct-upload.mjs';
import { runMediaWorker } from '@/modules/media/worker';

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

interface SignalTarget {
  once(event: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
  off(event: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
}

export async function runMediaWorkerProcess(
  input: {
    cleanup?: () => Promise<void> | void;
    runWorker?: typeof runMediaWorker;
    signalTarget?: SignalTarget;
  } = {}
) {
  if (process.env.STARAIGC_ENV === 'production') {
    validateProductionCosDirectUploadConfig();
  }
  const controller = new AbortController();
  const signalTarget = input.signalTarget || process;
  const abort = () => controller.abort();

  signalTarget.once('SIGINT', abort);
  signalTarget.once('SIGTERM', abort);
  try {
    await (input.runWorker || runMediaWorker)({ signal: controller.signal });
  } finally {
    signalTarget.off('SIGINT', abort);
    signalTarget.off('SIGTERM', abort);
    await (input.cleanup || closeDb)();
  }
}

if (isMainModule) {
  runMediaWorkerProcess().catch((error) => {
    console.error(
      JSON.stringify({
        code:
          error instanceof Error && 'code' in error
            ? error.code
            : 'MEDIA_WORKER_FAILED',
        message: error instanceof Error ? error.message : '媒体 Worker 失败',
      })
    );
    process.exitCode = 1;
  });
}
