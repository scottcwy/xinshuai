import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { getAllConfigs, isMaskedConfigValue } from '@/modules/config/service';
import { getTestSpec, runTest } from '@/modules/config/settings-test';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respErrorFromUnknown } from '@/lib/resp';

async function POST({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'settings.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    const group: string = body?.group;
    const inputs: Record<string, string> = body?.inputs || {};
    const overrides: Record<string, string> = body?.configs || {};
    if (!group) return respErr('VALIDATION_ERROR', '缺少 group');

    const spec = getTestSpec(group);
    if (!spec)
      return respErr('VALIDATION_ERROR', `暂不支持测试服务「${group}」`);

    for (const field of spec.fields) {
      if (field.required && !inputs[field.name]) {
        return respErr('VALIDATION_ERROR', `请填写必填项：${field.label}`);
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
  } catch (error) {
    console.error('test admin setting failed', error);
    return respErrorFromUnknown(error);
  }
}

export const Route = createFileRoute('/api/admin/settings/test')({
  server: {
    handlers: { POST },
  },
});
