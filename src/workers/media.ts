import { pathToFileURL } from 'node:url';

import { runMediaWorker } from '@/modules/media/worker';

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  runMediaWorker().catch((error) => {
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
