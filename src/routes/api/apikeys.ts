import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import * as apikeys from '@/modules/apikeys/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import {
  respData,
  respErr,
  respErrorFromUnknown,
  respOk,
  respPage,
} from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get('pageSize') || '10'))
    );
    const search = searchParams.get('search') || undefined;

    const { items, total } = await apikeys.list(
      current.user.id,
      page,
      pageSize,
      search
    );
    return respPage(items, total);
  } catch (error) {
    console.error('list API keys failed', error);
    return respErrorFromUnknown(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    const { title } = body;

    if (!title) {
      return respErr('VALIDATION_ERROR', 'Title is required');
    }

    const key = await apikeys.create({
      userId: current.user.id,
      title,
    });

    return respData(key);
  } catch (error) {
    console.error('create API key failed', error);
    return respErrorFromUnknown(error);
  }
}

async function DELETE({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const { searchParams } = new URL(request.url);
    const keyId = searchParams.get('id');

    if (!keyId) {
      return respErr('VALIDATION_ERROR', 'Key ID is required');
    }

    await apikeys.remove({ userId: current.user.id, keyId });
    return respOk();
  } catch (error) {
    console.error('delete API key failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/apikeys')({
  server: {
    handlers: { GET, POST, DELETE },
  },
});
