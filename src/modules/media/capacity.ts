export const CAPACITY_LIMITS = {
  gigabyte: 1024 ** 3,
  totalBudgetBytes: 500 * 1024 ** 3,
  businessBudgetBytes: 400 * 1024 ** 3,
  backupReserveBytes: 100 * 1024 ** 3,
  warningRatio: 0.8,
  videoUploadBlockRatio: 0.9,
} as const;

type CapacityError = Error & { code: string };

function capacityError(code: string, message: string): CapacityError {
  const error = new Error(message) as CapacityError;
  error.code = code;
  return error;
}

function assertBytes(value: unknown, bucket: string) {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw capacityError('CAPACITY_INVALID', `${bucket} 容量必须是非负整数`);
  }
  return value as number;
}

export function evaluateBucketCapacity(input: {
  publicAssetsBytes: unknown;
  privateBusinessBytes: unknown;
  backupBytes: unknown;
}) {
  const publicAssetsBytes = assertBytes(
    input.publicAssetsBytes,
    'publicAssetsBytes'
  );
  const privateBusinessBytes = assertBytes(
    input.privateBusinessBytes,
    'privateBusinessBytes'
  );
  const backupBytes = assertBytes(input.backupBytes, 'backupBytes');
  const businessBytes = publicAssetsBytes + privateBusinessBytes;
  const totalBytes = businessBytes + backupBytes;
  const totalRatio = totalBytes / CAPACITY_LIMITS.totalBudgetBytes;
  const warningThresholdReached = totalRatio >= CAPACITY_LIMITS.warningRatio;
  const videoUploadBlockThresholdReached =
    totalRatio >= CAPACITY_LIMITS.videoUploadBlockRatio;

  return {
    buckets: {
      publicAssetsBytes,
      privateBusinessBytes,
      backupBytes,
    },
    businessBytes,
    businessRatio: businessBytes / CAPACITY_LIMITS.businessBudgetBytes,
    backupReserveRatio: backupBytes / CAPACITY_LIMITS.backupReserveBytes,
    totalBytes,
    totalRatio,
    warningThresholdReached,
    videoUploadBlockThresholdReached,
    blockVideoUploads: videoUploadBlockThresholdReached,
    backupsAllowed: true,
    status: videoUploadBlockThresholdReached
      ? 'video-upload-blocked'
      : warningThresholdReached
        ? 'warning'
        : 'normal',
  } as const;
}
