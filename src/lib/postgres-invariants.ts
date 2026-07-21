import { sql } from 'drizzle-orm';

import { envConfigs } from '@/config';

const LAST_ADMIN_INVARIANT_LOCK_ID = 7_141_923_517;
const INQUIRY_QUOTA_INVARIANT_LOCK_ID = 7_141_923_518;

async function lockPostgresInvariant(tx: any, lockId: number) {
  const provider = envConfigs.database_provider;
  if (provider !== 'postgresql' && provider !== 'postgres') return;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockId})`);
}

export async function lockLastAdminInvariant(tx: any) {
  await lockPostgresInvariant(tx, LAST_ADMIN_INVARIANT_LOCK_ID);
}

export async function lockInquiryQuotaInvariant(tx: any) {
  await lockPostgresInvariant(tx, INQUIRY_QUOTA_INVARIANT_LOCK_ID);
}
