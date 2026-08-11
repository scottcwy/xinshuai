import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { cancelAssignmentMediaProcessing } from '@/modules/media/assignment-upload';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string; assetId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    const reason =
      isRecord(body) && typeof body.reason === 'string'
        ? body.reason
        : undefined;
    return respData(
      await cancelAssignmentMediaProcessing({
        actorId: current.user.id,
        assignmentId: params.assignmentId,
        assetId: params.assetId,
        reason,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignments/$assignmentId/media/$assetId/cancel-processing'
)({
  server: { handlers: { POST } },
});
