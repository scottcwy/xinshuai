import { pathToFileURL } from 'node:url';
import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/core/db';
import { createEmailProvider } from '@/core/email/provider';
import { envConfigs } from '@/config';
import { systemAlert, workerHeartbeat } from '@/config/db/schema';
import { createSystemAlert } from '@/modules/alerts/service';
import { getAllConfigs } from '@/modules/config/service';
import { MEDIA_WORKER_HEARTBEAT_STALE_MS } from '@/modules/media/worker';

// 生产加固批次 B（B6）：Media Worker 心跳 stale 检测与告警闭环。
// 由外部 scheduler 周期性调用（如每 1-2 分钟）。stale 时写
// systemAlert(worker_heartbeat, critical) 并复用 createEmailProvider
// 发送邮件；已存在同类型 open 告警时跳过邮件防风暴；恢复时 resolve
// 同类型 open 告警。stale 时进程退出码非零，便于外部调度感知。

const MEDIA_WORKER_NAME = 'media-worker';
const ALERT_TYPE = 'worker_heartbeat';

export type WorkerStaleCheckResult = {
  stale: boolean;
  reason: 'HEARTBEAT_STALE' | 'HEARTBEAT_MISSING' | null;
  alertCreated: boolean;
  emailSent: boolean;
  resolvedAlerts: number;
};

export type WorkerStaleCheckDeps = {
  now?: Date;
  readHeartbeat?: () => Promise<{ lastSeenAt: Date } | null>;
  hasOpenAlert?: () => Promise<boolean>;
  createAlert?: (now: Date) => Promise<unknown>;
  resolveOpenAlerts?: (now: Date) => Promise<number>;
  sendEmail?: (input: {
    staleSeconds: number;
    lastSeenAt: Date | null;
    now: Date;
  }) => Promise<boolean>;
};

async function defaultReadHeartbeat() {
  const [row] = await db()
    .select({ lastSeenAt: workerHeartbeat.lastSeenAt })
    .from(workerHeartbeat)
    .where(eq(workerHeartbeat.workerName, MEDIA_WORKER_NAME))
    .limit(1);
  return row ?? null;
}

async function defaultHasOpenAlert() {
  const [row] = await db()
    .select({ id: systemAlert.id })
    .from(systemAlert)
    .where(
      and(eq(systemAlert.type, ALERT_TYPE), eq(systemAlert.status, 'open'))
    )
    .limit(1);
  return Boolean(row);
}

async function defaultCreateAlert(now: Date) {
  await createSystemAlert({
    type: ALERT_TYPE,
    severity: 'critical',
    message: `Media Worker 心跳超过 ${
      MEDIA_WORKER_HEARTBEAT_STALE_MS / 1000
    } 秒未更新，请检查容器状态`.slice(0, 2000),
    detectedAt: now,
  });
}

async function defaultResolveOpenAlerts(now: Date) {
  const rows = await db()
    .update(systemAlert)
    .set({ status: 'resolved', resolvedAt: now, resolvedBy: null })
    .where(
      and(eq(systemAlert.type, ALERT_TYPE), eq(systemAlert.status, 'open'))
    )
    .returning({ id: systemAlert.id });
  return rows.length;
}

async function defaultSendEmail(input: {
  staleSeconds: number;
  lastSeenAt: Date | null;
  now: Date;
}) {
  const recipient = envConfigs.ops_alert_email;
  if (!recipient) {
    console.warn(
      JSON.stringify({
        code: 'WORKER_STALE_EMAIL_SKIPPED',
        message: 'OPS_ALERT_EMAIL 未配置，跳过告警邮件（告警已持久化）',
      })
    );
    return false;
  }
  const configs = await getAllConfigs();
  const emailContext = createEmailProvider(configs);
  if (!emailContext) {
    console.warn(
      JSON.stringify({
        code: 'WORKER_STALE_EMAIL_UNAVAILABLE',
        message: '邮件 Provider 未配置，跳过告警邮件（告警已持久化）',
      })
    );
    return false;
  }
  const lastSeenText = input.lastSeenAt
    ? input.lastSeenAt.toISOString()
    : '（无心跳记录）';
  const result = await emailContext.provider.sendEmail({
    from: emailContext.from,
    to: recipient,
    subject: '【浮光 AIGC】Media Worker 心跳告警',
    text: `Media Worker 心跳已超过 ${input.staleSeconds} 秒未更新（阈值 ${
      MEDIA_WORKER_HEARTBEAT_STALE_MS / 1000
    } 秒）。最新 lastSeenAt：${lastSeenText}。请检查 media-worker 容器状态。`,
  });
  return result.success;
}

export async function runWorkerStaleCheck(
  input: WorkerStaleCheckDeps = {}
): Promise<WorkerStaleCheckResult> {
  const now = input.now ?? new Date();
  const staleSeconds = MEDIA_WORKER_HEARTBEAT_STALE_MS / 1000;
  const readHeartbeat = input.readHeartbeat ?? defaultReadHeartbeat;
  const hasOpenAlert = input.hasOpenAlert ?? defaultHasOpenAlert;
  const createAlert = input.createAlert ?? defaultCreateAlert;
  const resolveOpenAlerts = input.resolveOpenAlerts ?? defaultResolveOpenAlerts;
  const sendEmail = input.sendEmail ?? defaultSendEmail;

  const heartbeat = await readHeartbeat();
  const stale =
    !heartbeat ||
    now.getTime() - heartbeat.lastSeenAt.getTime() >
      MEDIA_WORKER_HEARTBEAT_STALE_MS;

  if (!stale) {
    const resolvedAlerts = await resolveOpenAlerts(now);
    return {
      stale: false,
      reason: null,
      alertCreated: false,
      emailSent: false,
      resolvedAlerts,
    };
  }

  const reason: WorkerStaleCheckResult['reason'] = heartbeat
    ? 'HEARTBEAT_STALE'
    : 'HEARTBEAT_MISSING';
  const openAlertExists = await hasOpenAlert();
  let alertCreated = false;
  let emailSent = false;
  if (!openAlertExists) {
    await createAlert(now);
    alertCreated = true;
    // 已存在同类型 open 告警时跳过邮件，防告警风暴。
    emailSent = await sendEmail({
      staleSeconds,
      lastSeenAt: heartbeat?.lastSeenAt ?? null,
      now,
    });
  }
  return {
    stale: true,
    reason,
    alertCreated,
    emailSent,
    resolvedAlerts: 0,
  };
}

export async function runWorkerStaleCheckProcess(
  input: WorkerStaleCheckDeps = {}
) {
  try {
    const result = await runWorkerStaleCheck(input);
    if (result.stale) {
      console.error(
        JSON.stringify({
          code: 'MEDIA_WORKER_STALE',
          reason: result.reason,
          alertCreated: result.alertCreated,
          emailSent: result.emailSent,
        })
      );
      process.exitCode = 1;
    } else {
      console.log(
        JSON.stringify({
          code: 'MEDIA_WORKER_OK',
          resolvedAlerts: result.resolvedAlerts,
        })
      );
    }
  } finally {
    await closeDb();
  }
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  runWorkerStaleCheckProcess().catch((error) => {
    console.error(
      JSON.stringify({
        code: 'WORKER_STALE_CHECK_FAILED',
        message: error instanceof Error ? error.message : 'stale 检查失败',
      })
    );
    process.exitCode = 1;
  });
}
