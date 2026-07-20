export interface AdminStorageCapacity {
  publicAssetsBytes: number;
  courseMediaBytes: number;
  attachmentsBytes: number;
  backupsBytes: number;
  totalBytes: number;
  budgetBytes: number;
  warningThresholdBytes: number;
  videoBlockThresholdBytes: number;
  videoUploadsBlocked: boolean;
  collectedAt: string;
  stale: boolean;
}

export function formatStorageBytes(value: number) {
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value < 1024 ** 4) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  return `${(value / 1024 ** 4).toFixed(1)} TB`;
}
