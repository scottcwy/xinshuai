import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import * as postsService from '@/modules/posts/service';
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
    await requireAdminPermission(request, 'site-content.read');
    const { searchParams } = new URL(request.url);

    // Single post (with content) — used by the editor
    const id = searchParams.get('id');
    if (id) {
      const post = await postsService.getById(id);
      if (!post) return respErr('NOT_FOUND', '文章不存在');
      return respData(post);
    }

    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get('pageSize') || '10'))
    );
    const search = searchParams.get('search') || undefined;
    const status = searchParams.get('status') || undefined;

    const { items, total } = await postsService.list({
      search,
      status,
      page,
      pageSize,
    });
    return respPage(items, total);
  } catch (error) {
    console.error('list posts failed', error);
    return respErrorFromUnknown(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const session = await requireAdminPermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const {
      slug,
      title,
      description,
      image,
      content,
      categories,
      authorName,
      status,
    } = await request.json();
    if (!slug || !title)
      return respErr('VALIDATION_ERROR', '请填写 slug 和标题');
    const result = await postsService.create({
      userId: session.user.id,
      slug,
      title,
      description,
      image,
      content,
      categories,
      authorName,
      status,
    });
    return respData(result);
  } catch (error) {
    console.error('create post failed', error);
    return respErrorFromUnknown(error);
  }
}

async function PUT({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const {
      id,
      slug,
      title,
      description,
      image,
      content,
      categories,
      authorName,
      status,
    } = await request.json();
    if (!id) return respErr('VALIDATION_ERROR', '缺少 ID');
    const result = await postsService.update(id, {
      slug,
      title,
      description,
      image,
      content,
      categories,
      authorName,
      status,
    });
    return respData(result);
  } catch (error) {
    console.error('update post failed', error);
    return respErrorFromUnknown(error);
  }
}

async function DELETE({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return respErr('VALIDATION_ERROR', '缺少 ID');
    await postsService.remove(id);
    return respOk();
  } catch (error) {
    console.error('delete post failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/posts')({
  server: {
    handlers: { GET, POST, PUT, DELETE },
  },
});
