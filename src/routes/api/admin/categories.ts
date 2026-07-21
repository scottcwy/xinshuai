import { createFileRoute } from '@tanstack/react-router';

import { getAuth } from '@/core/auth';
import { hasPermission } from '@/modules/rbac/service';
import * as taxonomyService from '@/modules/taxonomy/service';
import { respData, respErr, respOk, respPage } from '@/lib/resp';

async function checkAdmin(request: Request) {
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) throw new Error('登录状态已失效');
  const isAdmin = await hasPermission(session.user.id, 'admin.*');
  if (!isAdmin) throw new Error('无权访问');
  return session;
}

async function GET({ request }: { request: Request }) {
  try {
    const session = await checkAdmin(request);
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
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const session = await checkAdmin(request);
    const { slug, title, description } = await request.json();
    if (!slug || !title) return respErr('请填写 slug 和标题');
    const result = await taxonomyService.create({
      userId: session.user.id,
      slug,
      type: 'category',
      title,
      description,
    });
    return respData(result);
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

async function PUT({ request }: { request: Request }) {
  try {
    await checkAdmin(request);
    const { id, slug, title, description, status } = await request.json();
    if (!id) return respErr('缺少 ID');
    const result = await taxonomyService.update(id, {
      slug,
      title,
      description,
      status,
    });
    return respData(result);
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

async function DELETE({ request }: { request: Request }) {
  try {
    await checkAdmin(request);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return respErr('缺少 ID');
    await taxonomyService.remove(id);
    return respOk();
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

export const Route = createFileRoute('/api/admin/categories')({
  server: {
    handlers: { GET, POST, PUT, DELETE },
  },
});
