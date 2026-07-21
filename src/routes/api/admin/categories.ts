import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import * as taxonomyService from '@/modules/taxonomy/service';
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

    // If ?all=true, return all categories (for dropdowns)
    if (searchParams.get('all') === 'true') {
      const items = await taxonomyService.getAll('category');
      return respData(items);
    }

    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get('pageSize') || '10'))
    );
    const search = searchParams.get('search') || undefined;

    const { items, total } = await taxonomyService.list({
      type: 'category',
      search,
      page,
      pageSize,
    });
    return respPage(items, total);
  } catch (error) {
    console.error('list categories failed', error);
    return respErrorFromUnknown(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const session = await requireAdminPermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const { slug, title, description } = await request.json();
    if (!slug || !title)
      return respErr('VALIDATION_ERROR', '请填写 slug 和标题');
    const result = await taxonomyService.create({
      userId: session.user.id,
      slug,
      type: 'category',
      title,
      description,
    });
    return respData(result);
  } catch (error) {
    console.error('create category failed', error);
    return respErrorFromUnknown(error);
  }
}

async function PUT({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const { id, slug, title, description, status } = await request.json();
    if (!id) return respErr('VALIDATION_ERROR', '缺少 ID');
    const result = await taxonomyService.update(id, {
      slug,
      title,
      description,
      status,
    });
    return respData(result);
  } catch (error) {
    console.error('update category failed', error);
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
    await taxonomyService.remove(id);
    return respOk();
  } catch (error) {
    console.error('delete category failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/categories')({
  server: {
    handlers: { GET, POST, PUT, DELETE },
  },
});
