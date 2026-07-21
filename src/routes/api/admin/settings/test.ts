import { createFileRoute } from '@tanstack/react-router';

import { getAuth } from '@/core/auth';
import { getAllConfigs, isMaskedConfigValue } from '@/modules/config/service';
import { getTestSpec, runTest } from '@/modules/config/settings-test';
import { hasPermission } from '@/modules/rbac/service';
import { respData, respErr } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) return respErr('登录状态已失效');

    const isAdmin = await hasPermission(
      session.user.id,
      'admin.settings.write'
    );
    if (!isAdmin) return respErr('无权访问');

    const body = await request.json();
    const group: string = body?.group;
    const inputs: Record<string, string> = body?.inputs || {};
    const overrides: Record<string, string> = body?.configs || {};
    if (!group) return respErr('缺少 group');

    const spec = getTestSpec(group);
    if (!spec) return respErr(`暂不支持测试服务「${group}」`);

    for (const field of spec.fields) {
      if (field.required && !inputs[field.name]) {
        return respErr(`请填写必填项：${field.label}`);
      }
    }

    // Test against the values currently entered in the form (possibly unsaved),
    // falling back to saved config. Masked secrets mean "unchanged" — skip them
    // so the real saved value applies instead of the bullet placeholder.
    const configs = await getAllConfigs();
    for (const [key, value] of Object.entries(overrides)) {
      if (typeof value === 'string' && !isMaskedConfigValue(value)) {
        configs[key] = value;
      }
    }

    const result = await runTest(group, inputs, configs);
    return respData(result);
  } catch (error: any) {
    return respErr(error.message || '服务器内部错误，请稍后重试');
  }
}

export const Route = createFileRoute('/api/admin/settings/test')({
  server: {
    handlers: { POST },
  },
});
