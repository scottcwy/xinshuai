import { collectStorageCapacitySnapshot } from '@/modules/media/capacity-service';

const result = await collectStorageCapacitySnapshot();
console.log(
  JSON.stringify({
    collectedAt: result.collectedAt,
    totalBytes: result.totalBytes,
    stale: result.stale,
  })
);
