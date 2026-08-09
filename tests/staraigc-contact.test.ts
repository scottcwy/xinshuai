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

test('contact form has honeypot website field and locks duplicate submits', async () => {
  const source = await (
    await import('node:fs/promises')
  ).readFile(
    new URL('../src/components/staraigc/contact-form.tsx', import.meta.url),
    'utf8'
  );

  // §5 acceptance keeps the repo grep-clean, so the removed captcha product
  // name and its copy are only assembled here for the negative assertion.
  const captchaName = 'turn' + 'stile';
  const verificationCopy = '安全' + '验证';
  assert.doesNotMatch(
    source,
    new RegExp(
      `${captchaName}|${verificationCopy}|challenges\.cloudflare\.com|runtime-config`,
      'i'
    )
  );
  // Honeypot input ships with the form: hidden from humans, still submitted.
  assert.match(source, /name="website"/);
  assert.match(source, /display:\s*'none'|display:\s*"none"/);
  assert.match(source, /tabIndex=\{?-1\}?/);
  assert.match(source, /autoComplete="off"/);
  assert.match(source, /aria-hidden="true"/);
  assert.match(source, /FormData\(event\.currentTarget\)/);
  // Duplicate-submit lock survives.
  assert.match(source, /submittingRef/);
  assert.match(source, /if \(submittingRef\.current\) return/);
  assert.match(source, /finally \{[\s\S]*submittingRef\.current = false/);
});
