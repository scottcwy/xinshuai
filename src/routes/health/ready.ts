import { createFileRoute } from '@tanstack/react-router';
import { sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { validateProductionCosDirectUploadConfig } from '@/config/cos-direct-upload.mjs';
import { isMediaTempDirectoryWritable } from '@/modules/media/temp-storage';

function notReady() {
  return Response.json(
    { status: 'not_ready' },
    {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

async function GET() {
  if (!envConfigs.auth_secret) return notReady();

  try {
    if (process.env.STARAIGC_ENV === 'production') {
      validateProductionCosDirectUploadConfig();
    }
    if (!(await isMediaTempDirectoryWritable(envConfigs.media_temp_dir))) {
      return notReady();
    }
    await db().execute(sql`select 1`);
    return Response.json(
      { status: 'ready' },
      {
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch {
    return notReady();
  }
}

export const Route = createFileRoute('/health/ready')({
  server: {
    handlers: { GET },
  },
});
