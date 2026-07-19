import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseSiteContentForKey,
  SITE_CONTENT_KEYS,
} from '../../src/modules/site-content/policy.ts';

// ── RED: arbitrary JSON rejected ──────────────────────────────────

test('rejects arbitrary component names, CSS, and HTML templates in site content', () => {
  const payload = {
    theme: 'dark',
    sections: [
      {
        type: 'custom-hero',
        component: 'CustomHeroBlock',
        css: '.hero { background: red; }',
        html: '<div class="hero">Custom HTML</div>',
      },
    ],
    colors: { primary: '#ff0000' },
  };
  assert.throws(
    () => parseSiteContentForKey('site-config', payload),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () => parseSiteContentForKey('home-content', payload),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects deployment and routing configuration in site content', () => {
  const payload = {
    domain: 'custom.example.com',
    routes: ['/custom-page', '/another'],
    deploy: { env: 'prod', region: 'us-east-1' },
    meta: { robots: 'noindex' },
  };
  assert.throws(
    () => parseSiteContentForKey('site-config', payload),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () => parseSiteContentForKey('home-content', payload),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects arbitrary section types in home-content', () => {
  const payload = {
    hero: { title: 'Hello', accent: 'World' },
    customSections: [
      { type: 'testimonials', data: 'some arbitrary data' },
      { type: 'timeline', events: [] },
    ],
    arbitraryKey: 'should be rejected',
  };
  assert.throws(
    () => parseSiteContentForKey('home-content', payload),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects unknown nested fields instead of silently stripping them', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: { ...base.hero, component: 'HeroBlock' },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: {
          ...base.hero,
          primaryAction: { ...base.hero.primaryAction, css: 'color:red' },
        },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...validSiteConfig(),
        inquiryServices: [
          { id: 'svc', label: 'Service', sortOrder: 0, icon: 'sparkles' },
        ],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects control characters and HTML tags in content text', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: { ...base.hero, description: 'hello\u0000world' },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: { ...base.hero, description: '<strong>hello</strong>' },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...validSiteConfig(),
        footerText: 'footer\u0000text',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

// ── RED: site-config field constraints ─────────────────────────────

test('rejects missing required site-config fields', () => {
  assert.throws(
    () => parseSiteContentForKey('site-config', {}),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () => parseSiteContentForKey('site-config', { brandName: 'Just Name' }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects empty brandName and footerText', () => {
  const base = validSiteConfig();
  assert.throws(
    () => parseSiteContentForKey('site-config', { ...base, brandName: '' }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () => parseSiteContentForKey('site-config', { ...base, footerText: '' }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects brandName and footerText exceeding 200 characters', () => {
  const base = validSiteConfig();
  const long = 'A'.repeat(201);
  assert.throws(
    () => parseSiteContentForKey('site-config', { ...base, brandName: long }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () => parseSiteContentForKey('site-config', { ...base, footerText: long }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects invalid contactEmail formats', () => {
  const base = validSiteConfig();
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        contactEmail: 'not-an-email',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        contactEmail: '',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        contactEmail: 'A'.repeat(255) + '@example.com',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects non-https icpUrl', () => {
  const base = validSiteConfig();
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        icpUrl: 'http://example.com',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        icpUrl: 'javascript:alert(1)',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        icpUrl: 'data:text/html,<script>alert(1)</script>',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        icpUrl: '//evil.com',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects contactPhone and address exceeding length', () => {
  const base = validSiteConfig();
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        contactPhone: '0'.repeat(51),
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        address: 'A'.repeat(501),
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects icpNumber exceeding 100 characters', () => {
  const base = validSiteConfig();
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        icpNumber: '0'.repeat(101),
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects inquiryServices with too few, too many, or invalid items', () => {
  const base = validSiteConfig();

  // empty array
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        inquiryServices: [],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // 21 items
  const many = Array.from({ length: 21 }, (_, i) => ({
    id: `svc-${i}`,
    label: `Service ${i}`,
    sortOrder: i,
  }));
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        inquiryServices: many,
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // invalid id format
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        inquiryServices: [{ id: 'Invalid ID!', label: 'Test', sortOrder: 0 }],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // duplicate ids
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        inquiryServices: [
          { id: 'same-id', label: 'One', sortOrder: 0 },
          { id: 'same-id', label: 'Two', sortOrder: 1 },
        ],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // label too short
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        inquiryServices: [{ id: 'svc', label: '', sortOrder: 0 }],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // sortOrder out of range
  assert.throws(
    () =>
      parseSiteContentForKey('site-config', {
        ...base,
        inquiryServices: [{ id: 'svc', label: 'Test', sortOrder: 100001 }],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

// ── RED: home-content field constraints ────────────────────────────

test('rejects home-content with extra unrecognised top-level keys', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        customHero: 'anything',
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        templates: [],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects hero with missing required fields', () => {
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...validHomeContent(),
        hero: {},
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects hero actions with unsafe href values', () => {
  const base = validHomeContent();
  const unsafeActions = [
    'javascript:void(0)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.com',
    'http://example.com',
  ];
  for (const href of unsafeActions) {
    assert.throws(
      () =>
        parseSiteContentForKey('home-content', {
          ...base,
          hero: {
            ...base.hero,
            primaryAction: { label: 'Click', href },
          },
        }),
      (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
    );
  }
});

test('rejects imageAssetId exceeding 128 characters', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: { ...base.hero, imageAssetId: 'A'.repeat(129) },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects company principles with too few, too many, or invalid items', () => {
  const base = validHomeContent();

  // empty
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        company: { ...base.company, principles: [] },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // 7 items (max 6)
  const tooMany = Array.from({ length: 7 }, (_, i) => ({
    id: `principle-${i}`,
    title: `Title ${i}`,
    description: `Description ${i}`,
    sortOrder: i,
  }));
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        company: { ...base.company, principles: tooMany },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // duplicate ids
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        company: {
          ...base.company,
          principles: [
            { id: 'dup', title: 'A', description: 'A', sortOrder: 0 },
            { id: 'dup', title: 'B', description: 'B', sortOrder: 1 },
          ],
        },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects businesses with too few, too many, or unsafe href', () => {
  const base = validHomeContent();

  // empty
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        businesses: [],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // 9 items (max 8)
  const tooMany = Array.from({ length: 9 }, (_, i) => ({
    id: `biz-${i}`,
    title: `Biz ${i}`,
    description: `Desc ${i}`,
    detail: `Detail ${i}`,
    href: '/portfolio',
    actionLabel: 'View',
    sortOrder: i,
  }));
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        businesses: tooMany,
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // javascript: href
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        businesses: [
          {
            id: 'biz',
            title: 'Biz',
            description: 'Desc',
            detail: 'Detail',
            href: 'javascript:alert(1)',
            actionLabel: 'View',
            sortOrder: 0,
          },
        ],
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects FAQ items with too many items or invalid id', () => {
  const base = validHomeContent();

  // 21 items (max 20)
  const tooMany = Array.from({ length: 21 }, (_, i) => ({
    id: `faq-${i}`,
    question: `Q ${i}`,
    answer: `A ${i}`,
    sortOrder: i,
  }));
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        faq: { ...base.faq, items: tooMany },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );

  // answer too long (5001 chars)
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        faq: {
          ...base.faq,
          items: [
            {
              id: 'faq-long',
              question: 'Q?',
              answer: 'A'.repeat(5001),
              sortOrder: 0,
            },
          ],
        },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects CTA notes with too many items', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        cta: {
          ...base.cta,
          notes: Array.from({ length: 7 }, (_, i) => `n${i}`),
        },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects home-content CTA action with unsafe href', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        cta: {
          ...base.cta,
          action: { label: 'Go', href: 'javascript:alert(1)' },
        },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects description fields exceeding 2000 characters', () => {
  const base = validHomeContent();
  const long = 'A'.repeat(2001);
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: { ...base.hero, description: long },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

test('rejects hero title exceeding 200 characters', () => {
  const base = validHomeContent();
  assert.throws(
    () =>
      parseSiteContentForKey('home-content', {
        ...base,
        hero: { ...base.hero, title: 'A'.repeat(201) },
      }),
    (error) => error.code === 'SITE_CONTENT_SCHEMA_INVALID'
  );
});

// ── GREEN: valid payloads accepted ─────────────────────────────────

test('accepts the frozen site-config example from API.md verbatim', () => {
  const payload = {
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
  assert.doesNotThrow(() => parseSiteContentForKey('site-config', payload));
});

test('accepts site-config with optional fields populated', () => {
  const payload = {
    brandName: '浮光AIGC',
    logoImageAssetId: 'abc-123-def',
    contactEmail: 'hello@staraigc.cn',
    contactPhone: '400-123-4567',
    address: '南京市鼓楼区',
    footerText: '浮光AIGC © 2026',
    icpNumber: '苏ICP备12345678号',
    icpUrl: 'https://beian.miit.gov.cn',
    inquiryServices: [
      { id: 'ai-workflow', label: '企业 AI 工作流', sortOrder: 0 },
      { id: 'commercial-imaging', label: '商业影像', sortOrder: 1 },
    ],
  };
  assert.doesNotThrow(() => parseSiteContentForKey('site-config', payload));
});

test('accepts the frozen home-content example from API.md verbatim', () => {
  const payload = validHomeContent();
  assert.doesNotThrow(() => parseSiteContentForKey('home-content', payload));
});

test('accepts empty FAQ items and empty CTA notes', () => {
  const base = validHomeContent();
  const payload = {
    ...base,
    faq: { ...base.faq, items: [] },
    cta: { ...base.cta, notes: [] },
  };
  assert.doesNotThrow(() => parseSiteContentForKey('home-content', payload));
});

test('accepts https href with query and fragment', () => {
  const base = validHomeContent();
  const payload = {
    ...base,
    hero: {
      ...base.hero,
      primaryAction: {
        label: 'Consult',
        href: 'https://example.com/contact?utm=home#section',
      },
    },
  };
  assert.doesNotThrow(() => parseSiteContentForKey('home-content', payload));
});

test('accepts site-config with all inquiryServices fields at boundaries', () => {
  const services = Array.from({ length: 20 }, (_, i) => ({
    id: `svc-${i}`,
    label: `S`,
    sortOrder: i,
  }));
  const payload = { ...validSiteConfig(), inquiryServices: services };
  assert.doesNotThrow(() => parseSiteContentForKey('site-config', payload));
});

test('accepts home-content at the max array bounds', () => {
  const base = validHomeContent();
  const maxPrinciples = Array.from({ length: 6 }, (_, i) => ({
    id: `p-${i}`,
    title: 'P',
    description: 'D',
    sortOrder: i,
  }));
  const maxBusinesses = Array.from({ length: 8 }, (_, i) => ({
    id: `b-${i}`,
    title: 'B',
    description: 'D',
    detail: 'De',
    href: '/portfolio',
    actionLabel: 'V',
    sortOrder: i,
  }));
  assert.doesNotThrow(() =>
    parseSiteContentForKey('home-content', {
      ...base,
      company: { ...base.company, principles: maxPrinciples },
      businesses: maxBusinesses,
    })
  );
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
