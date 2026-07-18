import { createFileRoute } from '@tanstack/react-router';
import { sql } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';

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
