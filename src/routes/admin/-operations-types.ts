export interface MonitoringSection<Data = unknown> {
  ok: boolean;
  source: string;
  collectedAt: string;
  error?: string | null;
  stale?: boolean;
  data?: Data;
}

export interface AppMonitoringData {
  alive: boolean;
  ready: boolean;
  readyIssues: string[];
  version: string | null;
  nodeVersion: string | null;
  startedAt: string;
  uptimeSeconds: number;
}

export interface DatabaseMonitoringData {
  connected: boolean;
  probeMs: number;
  currentConnections: number | null;
  maxConnections: number | null;
  poolLimit: number;
  connectionStatsUnavailable: string | null;
}

export interface MediaSummaryData {
  statusCounts: Record<string, number>;
  last24h: Record<string, number>;
  stuckCount: number;
  failedCount: number;
}

export interface WorkerMonitoringData {
  present: boolean;
  workerName: string;
  workerId: string | null;
  lastSeenAt: string | null;
  stale: boolean;
  staleAfterSeconds: number;
}

export interface CapacityMonitoringData {
  present: boolean;
  collectedAt: string | null;
  stale: boolean;
  staleAfterSeconds: number;
  reason?: string;
  publicAssetsBytes?: number;
  courseMediaBytes?: number;
  attachmentsBytes?: number;
  backupsBytes?: number;
  businessBytes?: number;
  totalBytes?: number;
  totalRatio?: number;
  remainingBytes?: number | null;
  remainingRatio?: number | null;
  warningRatio?: number;
  blockRatio?: number;
}

export interface AlertMonitoringItem {
  id: string;
  type: string;
  severity: string;
  message: string;
  detectedAt: string | null;
}

export interface AlertsMonitoringData {
  openTotal: number;
  openBySeverity: Record<string, number>;
  recent: AlertMonitoringItem[];
}

export interface OperationsStatus {
  collectedAt: string;
  app: MonitoringSection<AppMonitoringData>;
  database: MonitoringSection<DatabaseMonitoringData>;
  media: MonitoringSection<MediaSummaryData>;
  worker: MonitoringSection<WorkerMonitoringData>;
  capacity: MonitoringSection<CapacityMonitoringData>;
  alerts: MonitoringSection<AlertsMonitoringData>;
}

export interface MediaTaskItem {
  id: string;
  assetId: string;
  kind: string;
  status: string;
  attempts: number;
  startedAt: string | null;
  leaseExpiresAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OperationsMediaDetail {
  collectedAt: string;
  source: string;
  statusCounts: Record<string, number>;
  last24h: Record<string, number>;
  stuckJobs: MediaTaskItem[];
  failedJobs: MediaTaskItem[];
}
