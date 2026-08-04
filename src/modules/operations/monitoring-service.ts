import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  lt,
  sql,
} from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  mediaJob,
  storageCapacitySnapshot,
  systemAlert,
  workerHeartbeat,
} from '@/config/db/schema';
import { CAPACITY_LIMITS } from '@/modules/media/capacity';
import { STORAGE_CAPACITY_STALE_AFTER_MS } from '@/modules/media/capacity-service';
import { isMediaTempDirectoryWritable } from '@/modules/media/temp-storage';

import {
  errorMessage,
  isStale,
  MEDIA_JOB_STATUS_KEYS,
  MEDIA_TASK_24H_MS,
  MEDIA_WORKER_HEARTBEAT_STALE_AFTER_MS,
  numberFromRow,
  reduceStatusCounts,
  rowsOf,
  toIso,
} from './monitoring';

const MEDIA_WORKER_NAME = 'media-worker';
const MAX_JOB_LIST = 20;

function sectionFailure(source: string, now: Date, error: unknown) {
  return {
    ok: false,
    source,
    collectedAt: now.toISOString(),
    error: errorMessage(error),
  };
}

// ── 应用：存活 / 就绪 / 版本 / Node 运行时 / 启动时间 ──────────────────────

async function collectApp(now: Date) {
  const source = 'process + /health 就绪检查';
  const readyIssues: string[] = [];
  let ready = true;

  if (!envConfigs.auth_secret) {
    ready = false;
    readyIssues.push('AUTH_SECRET 未配置');
  }
  try {
    if (!(await isMediaTempDirectoryWritable(envConfigs.media_temp_dir))) {
      ready = false;
      readyIssues.push('媒体临时目录不可写');
    }
  } catch {
    ready = false;
    readyIssues.push('媒体临时目录检查失败');
  }
  try {
    await db().execute(sql`select 1`);
  } catch {
    ready = false;
    readyIssues.push('数据库探测失败');
  }

  const rawUptime =
    typeof process !== 'undefined' && typeof process.uptime === 'function'
      ? process.uptime()
      : 0;
  const uptimeSeconds = Math.max(0, Math.floor(rawUptime || 0));
  const startedAt = new Date(now.getTime() - uptimeSeconds * 1000);
  return {
    ok: true,
    source,
    collectedAt: now.toISOString(),
    data: {
      alive: true,
      ready,
      readyIssues,
      version: process.env.BUILD_REVISION?.trim() || null,
      nodeVersion: typeof process !== 'undefined' ? process.version : null,
      startedAt: startedAt.toISOString(),
      uptimeSeconds,
    },
  };
}

// ── 数据库：探测耗时 / 当前连接数 / 最大连接数 / 应用连接池上限 ────────────

function readNumber(
  result: unknown,
  keys: string[],
  providerLabel: string
): { value: number | null; unavailable: string | null } {
  try {
    const row = rowsOf(result)[0];
    const value = numberFromRow(row, keys);
    if (value === null) {
      return {
        value: null,
        unavailable: `${providerLabel} 查询未返回有效数值`,
      };
    }
    return { value, unavailable: null };
  } catch {
    return { value: null, unavailable: `${providerLabel} 查询失败` };
  }
}

async function collectDatabase(now: Date) {
  const provider = envConfigs.database_provider;
  const source = `${provider || 'unknown'} 连接探测 + 连接统计`;

  const startedAt = Date.now();
  let probeMs = 0;
  let connected = false;
  try {
    await db().execute(sql`select 1`);
    probeMs = Date.now() - startedAt;
    connected = true;
  } catch (error) {
    probeMs = Date.now() - startedAt;
    return {
      ok: false,
      source,
      collectedAt: now.toISOString(),
      error: errorMessage(error, '数据库连接失败'),
      data: {
        connected: false,
        probeMs,
        currentConnections: null,
        maxConnections: null,
        poolLimit: Number(envConfigs.db_max_connections || 1),
      },
    };
  }

  let currentConnections: number | null = null;
  let maxConnections: number | null = null;
  let connectionStatsUnavailable: string | null = null;

  if (provider === 'postgres' || provider === 'postgresql') {
    const current = readNumber(
      await db().execute(
        sql`select count(*)::int as current_count from pg_stat_activity`
      ),
      ['current_count'],
      'pg_stat_activity'
    );
    const max = readNumber(
      await db().execute(sql`show max_connections`),
      ['max_connections'],
      'max_connections'
    );
    currentConnections = current.value;
    maxConnections = max.value;
    const issues = [current.unavailable, max.unavailable].filter(
      (item): item is string => Boolean(item)
    );
    connectionStatsUnavailable = issues.length ? issues.join('；') : null;
  } else if (provider === 'mysql') {
    const current = readNumber(
      await db().execute(sql`show status like 'Threads_connected'`),
      ['Value', 'value', 'Threads_connected'],
      'Threads_connected'
    );
    const max = readNumber(
      await db().execute(sql`select @@max_connections as max_connections`),
      ['max_connections'],
      'max_connections'
    );
    currentConnections = current.value;
    maxConnections = max.value;
    const issues = [current.unavailable, max.unavailable].filter(
      (item): item is string => Boolean(item)
    );
    connectionStatsUnavailable = issues.length ? issues.join('；') : null;
  } else {
    // SQLite/Turso/D1 是单连接文件或绑定，无独立连接统计。
    currentConnections = 1;
    maxConnections = 1;
  }

  return {
    ok: true,
    source,
    collectedAt: now.toISOString(),
    data: {
      connected,
      probeMs,
      currentConnections,
      maxConnections,
      poolLimit: Number(envConfigs.db_max_connections || 1),
      connectionStatsUnavailable,
    },
  };
}

// ── 媒体任务：状态计数 / 24 小时统计 / 卡住 / 失败 ─────────────────────────

function serializeMediaJob(job: any) {
  return {
    id: job.id,
    assetId: job.assetId,
    kind: job.kind,
    status: job.status,
    attempts: Number(job.attempts || 0),
    startedAt: toIso(job.startedAt),
    leaseExpiresAt: toIso(job.leaseExpiresAt),
    finishedAt: toIso(job.finishedAt),
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    createdAt: toIso(job.createdAt),
    updatedAt: toIso(job.updatedAt),
  };
}

async function collectMediaSummary(now: Date) {
  const since24h = new Date(now.getTime() - MEDIA_TASK_24H_MS);
  const [statusRows, last24hRows, stuckRows, failedRows] = await Promise.all([
    db()
      .select({ status: mediaJob.status, count: count() })
      .from(mediaJob)
      .groupBy(mediaJob.status),
    db()
      .select({ status: mediaJob.status, count: count() })
      .from(mediaJob)
      .where(gte(mediaJob.createdAt, since24h))
      .groupBy(mediaJob.status),
    db()
      .select({ count: count() })
      .from(mediaJob)
      .where(
        and(
          eq(mediaJob.status, 'running'),
          isNotNull(mediaJob.leaseExpiresAt),
          lt(mediaJob.leaseExpiresAt, now)
        )
      ),
    db()
      .select({ count: count() })
      .from(mediaJob)
      .where(eq(mediaJob.status, 'failed')),
  ]);
  return {
    ok: true,
    source: 'media_job',
    collectedAt: now.toISOString(),
    data: {
      statusCounts: reduceStatusCounts(statusRows),
      last24h: reduceStatusCounts(last24hRows),
      stuckCount: Number(stuckRows[0]?.count || 0),
      failedCount: Number(failedRows[0]?.count || 0),
    },
  };
}

async function collectMediaDetail(now: Date) {
  const since24h = new Date(now.getTime() - MEDIA_TASK_24H_MS);
  const [statusRows, last24hRows, stuckJobs, failedJobs] = await Promise.all([
    db()
      .select({ status: mediaJob.status, count: count() })
      .from(mediaJob)
      .groupBy(mediaJob.status),
    db()
      .select({ status: mediaJob.status, count: count() })
      .from(mediaJob)
      .where(gte(mediaJob.createdAt, since24h))
      .groupBy(mediaJob.status),
    db()
      .select({ job: mediaJob })
      .from(mediaJob)
      .where(
        and(
          eq(mediaJob.status, 'running'),
          isNotNull(mediaJob.leaseExpiresAt),
          lt(mediaJob.leaseExpiresAt, now)
        )
      )
      .orderBy(asc(mediaJob.leaseExpiresAt), asc(mediaJob.id))
      .limit(MAX_JOB_LIST),
    db()
      .select({ job: mediaJob })
      .from(mediaJob)
      .where(eq(mediaJob.status, 'failed'))
      .orderBy(desc(mediaJob.updatedAt), asc(mediaJob.id))
      .limit(MAX_JOB_LIST),
  ]);
  return {
    collectedAt: now.toISOString(),
    source: 'media_job',
    statusCounts: reduceStatusCounts(statusRows),
    last24h: reduceStatusCounts(last24hRows),
    stuckJobs: stuckJobs.map((row: { job: any }) => serializeMediaJob(row.job)),
    failedJobs: failedJobs.map((row: { job: any }) =>
      serializeMediaJob(row.job)
    ),
  };
}

// ── Media Worker 心跳 ──────────────────────────────────────────────────────

async function collectWorker(now: Date) {
  const [heartbeat] = await db()
    .select()
    .from(workerHeartbeat)
    .where(eq(workerHeartbeat.workerName, MEDIA_WORKER_NAME))
    .limit(1);

  if (!heartbeat) {
    return {
      ok: true,
      source: 'worker_heartbeat',
      collectedAt: now.toISOString(),
      data: {
        present: false,
        workerName: MEDIA_WORKER_NAME,
        workerId: null,
        lastSeenAt: null,
        stale: true,
        staleAfterSeconds: MEDIA_WORKER_HEARTBEAT_STALE_AFTER_MS / 1000,
      },
    };
  }
  return {
    ok: true,
    source: 'worker_heartbeat',
    collectedAt: now.toISOString(),
    data: {
      present: true,
      workerName: heartbeat.workerName,
      workerId: heartbeat.workerId,
      lastSeenAt: toIso(heartbeat.lastSeenAt),
      stale: isStale(
        heartbeat.lastSeenAt,
        MEDIA_WORKER_HEARTBEAT_STALE_AFTER_MS,
        now
      ),
      staleAfterSeconds: MEDIA_WORKER_HEARTBEAT_STALE_AFTER_MS / 1000,
    },
  };
}

// ── 对象存储容量快照 ───────────────────────────────────────────────────────

async function collectCapacity(now: Date) {
  const [snapshot] = await db()
    .select()
    .from(storageCapacitySnapshot)
    .orderBy(
      desc(storageCapacitySnapshot.collectedAt),
      desc(storageCapacitySnapshot.id)
    )
    .limit(1);

  if (!snapshot) {
    return {
      ok: true,
      source: 'storage_capacity_snapshot',
      collectedAt: now.toISOString(),
      data: {
        present: false,
        stale: true,
        staleAfterSeconds: STORAGE_CAPACITY_STALE_AFTER_MS / 1000,
        reason: '尚无容量快照，等待 storage:capacity 采集',
        remainingBytes: null,
        remainingRatio: null,
      },
    };
  }
  const publicAssetsBytes = Number(snapshot.publicAssetsBytes);
  const courseMediaBytes = Number(snapshot.courseMediaBytes);
  const attachmentsBytes = Number(snapshot.attachmentsBytes);
  const backupsBytes = Number(snapshot.backupsBytes);
  const totalBytes = Number(snapshot.totalBytes);
  const businessBytes = publicAssetsBytes + courseMediaBytes + attachmentsBytes;
  return {
    ok: true,
    source: 'storage_capacity_snapshot',
    collectedAt: now.toISOString(),
    data: {
      present: true,
      collectedAt: toIso(snapshot.collectedAt),
      stale: isStale(
        snapshot.collectedAt,
        STORAGE_CAPACITY_STALE_AFTER_MS,
        now
      ),
      staleAfterSeconds: STORAGE_CAPACITY_STALE_AFTER_MS / 1000,
      publicAssetsBytes,
      courseMediaBytes,
      attachmentsBytes,
      backupsBytes,
      businessBytes,
      totalBytes,
      totalRatio: totalBytes / CAPACITY_LIMITS.totalBudgetBytes,
      remainingBytes: CAPACITY_LIMITS.totalBudgetBytes - totalBytes,
      remainingRatio: 1 - totalBytes / CAPACITY_LIMITS.totalBudgetBytes,
      warningRatio: CAPACITY_LIMITS.warningRatio,
      blockRatio: CAPACITY_LIMITS.videoUploadBlockRatio,
    },
  };
}

// ── 系统告警 ───────────────────────────────────────────────────────────────

async function collectAlerts(now: Date) {
  const [severityRows, recentRows] = await Promise.all([
    db()
      .select({ severity: systemAlert.severity, count: count() })
      .from(systemAlert)
      .where(eq(systemAlert.status, 'open'))
      .groupBy(systemAlert.severity),
    db()
      .select()
      .from(systemAlert)
      .where(eq(systemAlert.status, 'open'))
      .orderBy(desc(systemAlert.detectedAt), desc(systemAlert.id))
      .limit(5),
  ]);
  const openBySeverity = { info: 0, warning: 0, critical: 0 };
  for (const row of severityRows as Array<{
    severity: string;
    count: number | string | null;
  }>) {
    const key = row.severity;
    if (key === 'info' || key === 'warning' || key === 'critical') {
      openBySeverity[key] = Number(row.count || 0);
    }
  }
  const openTotal =
    openBySeverity.info + openBySeverity.warning + openBySeverity.critical;
  return {
    ok: true,
    source: 'system_alert',
    collectedAt: now.toISOString(),
    data: {
      openTotal,
      openBySeverity,
      recent: recentRows.map((alert: any) => ({
        id: alert.id,
        type: alert.type,
        severity: alert.severity,
        message: alert.message,
        detectedAt: toIso(alert.detectedAt),
      })),
    },
  };
}

// ── 汇总入口：任一数据源独立失败，互不影响 ─────────────────────────────────

export async function collectOperationsStatus(now = new Date()) {
  const [app, database, media, worker, capacity, alerts] = await Promise.all([
    collectApp(now).catch((error) => sectionFailure('应用状态', now, error)),
    collectDatabase(now).catch((error) =>
      sectionFailure('数据库连接', now, error)
    ),
    collectMediaSummary(now).catch((error) =>
      sectionFailure('媒体任务', now, error)
    ),
    collectWorker(now).catch((error) =>
      sectionFailure('Media Worker 心跳', now, error)
    ),
    collectCapacity(now).catch((error) =>
      sectionFailure('对象存储容量', now, error)
    ),
    collectAlerts(now).catch((error) => sectionFailure('系统告警', now, error)),
  ]);
  return {
    collectedAt: now.toISOString(),
    app,
    database,
    media,
    worker,
    capacity,
    alerts,
  };
}

export async function collectMediaOperationsDetail(now = new Date()) {
  return collectMediaDetail(now);
}

export {
  MEDIA_JOB_STATUS_KEYS,
  MEDIA_WORKER_HEARTBEAT_STALE_AFTER_MS,
  STORAGE_CAPACITY_STALE_AFTER_MS,
};
