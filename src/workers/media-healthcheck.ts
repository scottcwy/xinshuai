import { closeDb } from '@/core/db';
import { checkMediaWorkerHealth } from '@/modules/media/worker';

/**
 * Media Worker 容器健康检查入口（compose.prodlike.yml media-worker.healthcheck）。
 * 同时验证进程存活与 heartbeat 新鲜度，单靠 PID 存在不算健康。
 */
let health;
try {
  health = await checkMediaWorkerHealth();
} finally {
  await closeDb();
}

if (!health.ok) {
  console.error(
    JSON.stringify({
      code: 'MEDIA_WORKER_UNHEALTHY',
      reason: health.reason,
    })
  );
  process.exit(1);
}
