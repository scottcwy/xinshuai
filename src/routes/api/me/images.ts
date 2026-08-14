import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { logMediaUploadFailure } from '@/modules/media/upload-failure-log';
import {
  claimMediaUploadRequest,
  failMediaUploadRequest,
  finalizeMediaUploadRequest,
} from '@/modules/media/upload-requests';
import {
  createPreflightUploadRequestHash,
  createUploadRequestHash,
  parseUserImageUpload,
  removeParsedUpload,
  validateAndUploadMedia,
  type ParsedUpload,
} from '@/modules/media/upload-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function uploadErrorResponse(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof typed?.code === 'string' ? typed.code : '';
  const code =
    rawCode === 'MEDIA_UPLOAD_INVALID' ? 'MEDIA_KIND_INVALID' : rawCode;
  const init =
    code === 'MEDIA_UPLOAD_BUSY' || code === 'IMAGE_RATE_LIMITED'
      ? { status: 429, headers: { 'Retry-After': '30' } }
      : undefined;
  return respErr(code || 'INTERNAL_ERROR', undefined, init);
}

function uploadBoundaryError(code: string, message: string) {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function requirePreflightState(
  value: { requestId: string; requestHash: string } | null
) {
  if (!value) {
    throw uploadBoundaryError(
      'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
      '上传请求状态无效'
    );
  }
  return value;
}

function hasOnlyImageFields(fields: Record<string, string>) {
  return (
    Object.keys(fields).length === 2 &&
    fields.kind === 'image' &&
    typeof fields.title === 'string'
  );
}

async function POST({ request }: { request: Request }) {
  let parsed: ParsedUpload | null = null;
  let claimed: { requestId: string } | null = null;
  let preflightState: { requestId: string; requestHash: string } | null = null;
  let actorId: string | null = null;
  try {
    const current = await requireActiveSessionUser(request);
    actorId = current.user.id;
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!idempotencyKey) return respErr('IDEMPOTENCY_CONFLICT');

    parsed = await parseUserImageUpload(
      request,
      async ({ fields, filename, mimeType }) => {
        if (!hasOnlyImageFields(fields)) {
          throw uploadBoundaryError('MEDIA_KIND_INVALID', '图片上传字段无效');
        }
        const preflightHash = createPreflightUploadRequestHash({
          kind: 'image',
          filename,
          mimeType,
        });
        const uploadRequest = await claimMediaUploadRequest({
          actorId: current.user.id,
          endpointScope: 'me-images',
          idempotencyKey,
          requestHash: preflightHash,
          kind: 'image',
          preflight: true,
        });
        if (uploadRequest.state === 'replay') {
          throw uploadBoundaryError(
            'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
            '上传请求状态无效'
          );
        }
        preflightState = {
          requestId: uploadRequest.requestId,
          requestHash: preflightHash,
        };
        if (uploadRequest.state === 'claimed') claimed = uploadRequest;
      }
    );
    if (!hasOnlyImageFields(parsed.fields)) {
      throw uploadBoundaryError('MEDIA_KIND_INVALID', '图片上传字段无效');
    }

    const preflight = requirePreflightState(preflightState);
    const requestHash = createUploadRequestHash({
      kind: 'image',
      title: parsed.fields.title,
      filename: parsed.file.filename,
      mimeType: parsed.file.mimeType,
      sha256: parsed.file.sha256,
      sizeBytes: parsed.file.sizeBytes,
    });
    const uploadRequest = await finalizeMediaUploadRequest({
      requestId: preflight.requestId,
      requestHash,
      preflightHash: preflight.requestHash,
      kind: 'image',
      actorId: current.user.id,
      endpointScope: 'me-images',
    });
    if (uploadRequest.state === 'replay') {
      return respData(uploadRequest.response, {
        status: uploadRequest.responseStatus,
      });
    }
    if (uploadRequest.state === 'claimed') claimed = uploadRequest;

    const result = await validateAndUploadMedia({
      actorId: current.user.id,
      endpointScope: 'me-images',
      kind: 'image',
      title: parsed.fields.title,
      parsed,
      uploadRequestId: uploadRequest.requestId,
    });
    return respData(result.responseData, { status: result.responseStatus });
  } catch (error) {
    logMediaUploadFailure({
      error,
      endpointScope: 'me-images',
      filename: parsed?.file.filename ?? null,
      sizeBytes: parsed?.file.sizeBytes ?? null,
      actorId,
    });
    if (claimed) {
      const response = uploadErrorResponse(error);
      await failMediaUploadRequest({
        requestId: claimed.requestId,
        responseStatus: response.status,
        response: null,
      }).catch(() => undefined);
      return response;
    }
    return uploadErrorResponse(error);
  } finally {
    await removeParsedUpload(parsed);
  }
}

export const Route = createFileRoute('/api/me/images')({
  server: { handlers: { POST } },
});
