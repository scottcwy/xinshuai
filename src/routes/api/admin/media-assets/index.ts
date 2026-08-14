import { createFileRoute } from '@tanstack/react-router';

import { requireAnyPermission, requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { mediaManagementErrorResponse } from '@/modules/media/http';
import { listAdminMediaAssets } from '@/modules/media/management-service';
import { logMediaUploadFailure } from '@/modules/media/upload-failure-log';
import {
  claimMediaUploadRequest,
  failMediaUploadRequest,
  finalizeMediaUploadRequest,
} from '@/modules/media/upload-requests';
import {
  assertVideoUploadPreflight,
  createPreflightUploadRequestHash,
  createUploadRequestHash,
  getRequestContentLength,
  parseAdminMediaUpload,
  parseUserImageUpload,
  removeParsedUpload,
  validateAndUploadMedia,
  type ParsedUpload,
} from '@/modules/media/upload-service';
import { hasPermission } from '@/modules/rbac/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function uploadErrorResponse(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof typed?.code === 'string' ? typed.code : '';
  const code =
    rawCode === 'MEDIA_UPLOAD_INVALID' ? 'MEDIA_KIND_INVALID' : rawCode;
  const init =
    code === 'MEDIA_UPLOAD_BUSY'
      ? {
          status: 429,
          headers: { 'Retry-After': '30' },
        }
      : undefined;
  return respErr(code || 'INTERNAL_ERROR', undefined, init);
}

function hasOnlyAdminMediaFields(fields: Record<string, string>) {
  const keys = Object.keys(fields);
  return (
    keys.length === 2 &&
    keys.includes('kind') &&
    keys.includes('title') &&
    typeof fields.kind === 'string' &&
    typeof fields.title === 'string'
  );
}

function hasNoUnknownAdminFields(fields: Record<string, string>) {
  return Object.keys(fields).every((key) => key === 'kind' || key === 'title');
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

async function POST({ request }: { request: Request }) {
  let parsed: ParsedUpload | null = null;
  let claimed: { requestId: string } | null = null;
  let preflightState: { requestId: string; requestHash: string } | null = null;
  let actorId: string | null = null;
  try {
    const current = await requireAnyPermission(request, [
      'media.write',
      'site-content.write',
    ]);
    actorId = current.user.id;
    const canWriteMedia = await hasPermission(current.user.id, 'media.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!idempotencyKey) {
      return respErr('IDEMPOTENCY_CONFLICT');
    }

    const contentLength = getRequestContentLength(request);
    const parseUpload = canWriteMedia
      ? parseAdminMediaUpload
      : parseUserImageUpload;
    parsed = await parseUpload(
      request,
      async ({ fields, filename, mimeType }) => {
        if (!hasNoUnknownAdminFields(fields)) {
          throw uploadBoundaryError('MEDIA_KIND_INVALID', '媒体字段无效');
        }
        const declaredKind = fields.kind?.trim().toLowerCase();
        const candidateKind =
          declaredKind === 'image' || declaredKind === 'video'
            ? declaredKind
            : mimeType.startsWith('video/')
              ? 'video'
              : 'image';
        if (
          declaredKind &&
          declaredKind !== 'image' &&
          declaredKind !== 'video'
        ) {
          throw uploadBoundaryError('MEDIA_KIND_INVALID', '媒体类型无效');
        }
        if (candidateKind === 'video' && !canWriteMedia) {
          throw uploadBoundaryError('FORBIDDEN', '无权上传视频');
        }
        if (candidateKind === 'video') {
          await assertVideoUploadPreflight(contentLength);
        }
        const preflightHash = createPreflightUploadRequestHash({
          kind: candidateKind,
          filename,
          mimeType,
        });
        const preflightClaim = await claimMediaUploadRequest({
          actorId: current.user.id,
          endpointScope: 'admin-media-assets',
          idempotencyKey,
          requestHash: preflightHash,
          kind: candidateKind,
          preflight: true,
        });
        if (preflightClaim.state === 'replay') {
          throw uploadBoundaryError(
            'MEDIA_UPLOAD_REQUEST_STATE_CONFLICT',
            '上传请求状态无效'
          );
        }
        preflightState = {
          requestId: preflightClaim.requestId,
          requestHash: preflightHash,
        };
        if (preflightClaim.state === 'claimed') {
          claimed = preflightClaim;
        }
      }
    );
    if (!hasOnlyAdminMediaFields(parsed.fields)) {
      throw uploadBoundaryError('MEDIA_KIND_INVALID', '媒体字段无效');
    }

    const kind = parsed.fields.kind.trim().toLowerCase();
    if (kind !== 'image' && kind !== 'video') {
      throw uploadBoundaryError('MEDIA_KIND_INVALID', '媒体类型无效');
    }
    if (kind === 'video' && !canWriteMedia) {
      throw uploadBoundaryError('FORBIDDEN', '无权上传视频');
    }
    const preflight = requirePreflightState(preflightState);

    const requestHash = createUploadRequestHash({
      kind,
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
      kind,
      actorId: current.user.id,
      endpointScope: 'admin-media-assets',
    });

    if (uploadRequest.state === 'replay') {
      return respData(uploadRequest.response, {
        status: uploadRequest.responseStatus,
      });
    }
    if (uploadRequest.state === 'claimed') {
      claimed = uploadRequest;
    }

    const result = await validateAndUploadMedia({
      actorId: current.user.id,
      endpointScope: 'admin-media-assets',
      kind,
      title: parsed.fields.title,
      parsed,
      contentLength,
      uploadRequestId: uploadRequest.requestId,
    });
    return respData(result.responseData, { status: result.responseStatus });
  } catch (error) {
    logMediaUploadFailure({
      error,
      endpointScope: 'admin-media-assets',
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

async function GET({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'media.read');
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const searchParams = new URL(request.url).searchParams;
    const kind = searchParams.get('kind');
    const status = searchParams.get('status');
    if (kind && kind !== 'image' && kind !== 'video') {
      return respErr('MEDIA_KIND_INVALID');
    }
    if (
      status &&
      status !== 'processing' &&
      status !== 'ready' &&
      status !== 'failed'
    ) {
      return respErr('MEDIA_ASSET_STATUS_INVALID');
    }
    const createdBy = searchParams.get('createdBy')?.trim() || undefined;
    if (createdBy && createdBy.length > 191) {
      return respErr('VALIDATION_ERROR');
    }
    const result = await listAdminMediaAssets({
      userId: current.user.id,
      page,
      pageSize,
      kind: kind as 'image' | 'video' | undefined,
      status: status as 'processing' | 'ready' | 'failed' | undefined,
      createdBy,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/media-assets/')({
  server: {
    handlers: { POST, GET },
  },
});
