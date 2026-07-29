import { createFileRoute } from '@tanstack/react-router';

function versionResponse(revision: string | null, status = 200) {
  return Response.json(
    { revision },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

async function GET() {
  const revision = process.env.BUILD_REVISION?.trim() || null;
  return revision ? versionResponse(revision) : versionResponse(null, 503);
}

export const Route = createFileRoute('/health/version')({
  server: {
    handlers: { GET },
  },
});
