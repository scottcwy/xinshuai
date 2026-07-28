import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = async (path) =>
  readFile(new URL(path, root), 'utf8').catch((error) =>
    error.code === 'ENOENT' ? '' : Promise.reject(error)
  );

test('all P0 route files mount dedicated StarAIGC blocks', async () => {
  const routes = [
    'about.tsx',
    'team/index.tsx',
    'team/$id.tsx',
    'portfolio/index.tsx',
    'portfolio/$id.tsx',
    'academy.tsx',
    'contact.tsx',
  ];
  for (const route of routes) {
    const source = await read(`src/routes/${route}`);
    assert.match(source, /@\/blocks\/staraigc\//, route);
    assert.match(source, /createFileRoute/, route);
    assert.match(source, /staraigcHead/, route);
  }
});

test('dynamic routes resolve content and call notFound for unknown ids', async () => {
  for (const route of ['team/$id.tsx', 'portfolio/$id.tsx']) {
    const source = await read(`src/routes/${route}`);
    assert.match(source, /notFound\(\)/, route);
    assert.match(source, /params\.id/, route);
  }
});

test('contact form submits approved fields through the inquiry API', async () => {
  const source = await read('src/components/staraigc/contact-form.tsx');
  for (const label of [
    '邮箱',
    '姓名',
    '公司名称',
    '服务类型',
    '预算范围',
    '需求描述',
  ])
    assert.match(source, new RegExp(label));
  assert.match(source, /apiPost\('\/api\/public\/inquiries'/);
  assert.match(source, /咨询已提交，我们会尽快与你联系。/);
  assert.match(source, /输入已保留/);
  assert.doesNotMatch(source, /mailto:/);
});
