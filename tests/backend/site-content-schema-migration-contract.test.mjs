import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { respErr } from '../../src/lib/resp.ts';
import {
  MIGRATIONS,
  parseSiteContentForKey,
  parseStoredSiteContentForKey,
} from '../../src/modules/site-content/policy.ts';

const root = path.resolve(import.meta.dirname, '../..');

async function readSource(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

// ── v1 现状解析保持向后兼容 ────────────────────────────────────────

test('parses v1 site-config stored JSON exactly like the current schema parser', () => {
  const payload = validSiteConfig();
  const parsed = parseStoredSiteContentForKey(
    'site-config',
    JSON.stringify(payload)
  );
  assert.deepEqual(parsed, parseSiteContentForKey('site-config', payload));
});

test('parses v1 home-content stored JSON with explicit schemaVersion 1', () => {
  const payload = validHomeContent();
  const parsed = parseStoredSiteContentForKey(
    'home-content',
    JSON.stringify(payload),
    1
  );
  assert.deepEqual(parsed, parseSiteContentForKey('home-content', payload));
});

test('keeps corrupt stored JSON mapped to INTERNAL_ERROR for v1', () => {
  assert.throws(
    () => parseStoredSiteContentForKey('site-config', '{not-json'),
    (error) => error.code === 'INTERNAL_ERROR'
  );
});

// ── 更高 schemaVersion：稳定错误码而非 INTERNAL_ERROR 泄露 ──────────

test('rejects schemaVersion without a migration chain with SITE_CONTENT_SCHEMA_TOO_NEW', () => {
  const stored = JSON.stringify(validSiteConfig());
  for (const schemaVersion of [2, 999]) {
    assert.throws(
      () => parseStoredSiteContentForKey('site-config', stored, schemaVersion),
      (error) =>
        error.code === 'SITE_CONTENT_SCHEMA_TOO_NEW' &&
        error.message === '站点内容数据版本暂不支持'
    );
  }
});

test('rejects invalid schemaVersion values with SITE_CONTENT_SCHEMA_TOO_NEW', () => {
  const stored = JSON.stringify(validSiteConfig());
  for (const schemaVersion of [0, -1, 1.5, Number.NaN]) {
    assert.throws(
      () => parseStoredSiteContentForKey('site-config', stored, schemaVersion),
      (error) => error.code === 'SITE_CONTENT_SCHEMA_TOO_NEW'
    );
  }
});

test('rejects a migration chain with a missing link', () => {
  const stored = JSON.stringify(validSiteConfig());
  try {
    MIGRATIONS[3] = (content) => content;
    assert.throws(
      () => parseStoredSiteContentForKey('site-config', stored, 3),
      (error) => error.code === 'SITE_CONTENT_SCHEMA_TOO_NEW'
    );
  } finally {
    delete MIGRATIONS[3];
  }
});

// ── MIGRATIONS 链可插拔 ────────────────────────────────────────────

test('applies a pluggable migration chain in order before schema parsing', () => {
  const original = { ...MIGRATIONS };
  const calls = [];
  try {
    MIGRATIONS[1] = (content) => {
      calls.push(1);
      return content;
    };
    MIGRATIONS[2] = (content) => {
      calls.push(2);
      return { ...content, footerText: '迁移后页脚' };
    };
    const parsed = parseStoredSiteContentForKey(
      'site-config',
      JSON.stringify(validSiteConfig()),
      2
    );
    assert.deepEqual(calls, [1, 2]);
    assert.equal(parsed.footerText, '迁移后页脚');
    assert.equal(parsed.brandName, '浮光AIGC');
  } finally {
    MIGRATIONS[1] = original[1];
    delete MIGRATIONS[2];
  }
});

// ── resp 映射：稳定 HTTP 状态码 ────────────────────────────────────

test('maps SITE_CONTENT_SCHEMA_TOO_NEW to HTTP 503 with a stable message', async () => {
  const response = respErr('SITE_CONTENT_SCHEMA_TOO_NEW');
  assert.equal(response.status, 503);
  const body = JSON.parse(await response.text());
  assert.equal(body.code, 'SITE_CONTENT_SCHEMA_TOO_NEW');
  assert.equal(body.message, '站点内容数据版本暂不支持，请稍后重试');
});

// ── helpers ────────────────────────────────────────────────────────

function validSiteConfig() {
  return {
    brandName: '浮光AIGC',
    logoImageAssetId: null,
    contactEmail: 'hello@staraigc.cn',
    contactPhone: null,
    address: '南京市',
    footerText: '浮光AIGC',
    icpNumber: null,
    icpUrl: null,
    inquiryServices: [
      { id: 'ai-workflow', label: '企业 AI 工作流', sortOrder: 0 },
    ],
  };
}

function validHomeContent() {
  return {
    hero: {
      eyebrow: '南京 · 服务全国',
      positioning: '让 AI 进入真实业务现场',
      title: '让 AI 进入',
      accent: '真实业务现场。',
      outline: '从概念到落地',
      description: '首页说明',
      primaryAction: { label: '预约业务咨询', href: '/contact' },
      secondaryAction: { label: '查看项目案例', href: '/portfolio' },
      note: '企业客户 · 内容团队 · AI 应用落地',
      imageAssetId: null,
    },
    company: {
      label: '浮光AIGC的工作方式',
      title: '工作方式标题',
      description: '工作方式说明',
      principles: [
        {
          id: 'business-goal',
          title: '业务目标',
          description: '说明',
          sortOrder: 0,
        },
      ],
    },
    businesses: [
      {
        id: 'ai-workflow',
        title: '企业 AI 工作流',
        description: '说明',
        detail: '需求分析 · 流程设计',
        href: '/portfolio',
        actionLabel: '查看案例',
        sortOrder: 0,
      },
    ],
    faq: {
      label: '合作问答',
      title: '关于合作',
      description: '说明',
      items: [
        {
          id: 'data-boundary',
          question: '如何处理资料？',
          answer: '回答',
          sortOrder: 0,
        },
      ],
    },
    cta: {
      label: '业务咨询',
      title: '让 AI 从想法走向执行。',
      description: '说明',
      action: { label: '预约业务咨询', href: '/contact' },
      notes: ['从业务问题出发'],
    },
  };
}

// ── service 层接线：读取路径必须把 document.schemaVersion 传入解析器 ──

test('service layer passes document.schemaVersion into every stored-content parse call', async () => {
  const service = await readSource('src/modules/site-content/service.ts');
  const calls = [
    ...service.matchAll(/parseStoredSiteContentForKey\(([^)]*)\)/g),
  ];
  assert.ok(
    calls.length >= 7,
    `expected at least 7 parseStoredSiteContentForKey calls, got ${calls.length}`
  );
  for (const match of calls) {
    const args = match[1];
    assert.match(
      args,
      /schemaVersion/,
      `parseStoredSiteContentForKey call is missing the schemaVersion argument: ${args}`
    );
  }
  // Every document read path resolves from the document row, never a hardcoded 1.
  // Prettier wraps these calls across lines, so match with \\s* between args.
  assert.match(
    service,
    /parseStoredSiteContentForKey\(\s*document\.key,\s*document\.draftJson,\s*document\.schemaVersion\s*\)/
  );
  assert.match(
    service,
    /parseStoredSiteContentForKey\(\s*document\.key,\s*version\.contentJson,\s*document\.schemaVersion\s*\)/
  );
  assert.match(
    service,
    /parseStoredSiteContentForKey\(\s*key,\s*version\.contentJson,\s*document\.schemaVersion\s*\)/
  );
});
