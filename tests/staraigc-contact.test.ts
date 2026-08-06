import assert from 'node:assert/strict';
import test from 'node:test';

import {
  validateContact,
  type ContactFormValues,
} from '../src/content/staraigc/contact';

const valid: ContactFormValues = {
  email: 'hello@example.com',
  name: '李雷',
  company: '星河科技',
  service: '企业 AI 工作流',
  budget: '10-20 万',
  message: '希望搭建销售自动化流程',
};

test('contact validation enforces email, name and service only', () => {
  assert.deepEqual(
    validateContact({ ...valid, email: '', name: '', service: '' }),
    {
      email: '请输入邮箱',
      name: '请输入姓名',
      service: '请选择服务类型',
    }
  );
  assert.equal(
    validateContact({ ...valid, email: 'bad' }).email,
    '请输入有效邮箱'
  );
  assert.deepEqual(validateContact(valid), {});
});

test('contact form reports Turnstile configuration and locks duplicate submits', async () => {
  const source = await (
    await import('node:fs/promises')
  ).readFile(
    new URL('../src/components/staraigc/contact-form.tsx', import.meta.url),
    'utf8'
  );

  assert.match(source, /configQuery\.isPending/);
  assert.match(source, /configQuery\.isError/);
  assert.match(source, /安全验证未配置/);
  assert.match(source, /submittingRef/);
  assert.match(source, /if \(submittingRef\.current\) return/);
  assert.match(source, /finally \{[\s\S]*submittingRef\.current = false/);
  assert.doesNotMatch(
    source,
    /!turnstileSiteKey\s*\|\|\s*siteConfigQuery\.isLoading/
  );
});
