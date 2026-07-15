import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildContactMailto,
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

test('mailto contains every supplied field and official recipient', () => {
  const href = buildContactMailto(valid);
  assert.match(href, /^mailto:hello@staraigc\.cn\?/);
  const params = new URLSearchParams(href.split('?')[1]);
  assert.equal(params.get('subject'), '企业 AI 工作流咨询｜李雷');
  assert.match(params.get('body') ?? '', /星河科技/);
  assert.match(params.get('body') ?? '', /希望搭建销售自动化流程/);
});
