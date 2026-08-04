import assert from 'node:assert/strict';
import test from 'node:test';

import { aiHotSlug, isHttpUrl, parseAiHotFeed, stripHtml } from './feed';

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>AI HOT — 精选</title>
    <item>
      <title><![CDATA[在单颗 AMD MI300X 上运行 DeepSeek V4 Flash]]></title>
      <link>https://aihot.virxact.com/items/cmseo63z710lvro2eblsf93az</link>
      <description><![CDATA[<p>正文摘要</p><p>🔗 <a href="https://example.com/x">阅读原文</a></p>]]></description>
      <pubDate>Tue, 04 Aug 2026 12:56:45 GMT</pubDate>
    </item>
    <item>
      <title><![CDATA[缺日期条目]]></title>
      <link>https://aihot.virxact.com/items/nodate</link>
      <description><![CDATA[<p>无日期</p>]]></description>
    </item>
    <item>
      <title><![CDATA[无链接条目（应被跳过）]]></title>
      <description><![CDATA[<p>缺 link</p>]]></description>
    </item>
    <item>
      <title><![CDATA[危险协议链接条目（应被跳过）]]></title>
      <link>javascript:alert(1)</link>
      <description><![CDATA[<p>危险</p>]]></description>
    </item>
    <item>
      <title><![CDATA[data 协议链接条目（应被跳过）]]></title>
      <link>data:text/html,<script>alert(1)</script></link>
      <description><![CDATA[<p>危险</p>]]></description>
    </item>
  </channel>
</rss>`;

test('parseAiHotFeed 提取 title/description/link/发布日期', () => {
  const items = parseAiHotFeed(SAMPLE_XML);
  assert.equal(items.length, 2);

  const first = items[0];
  assert.equal(first.title, '在单颗 AMD MI300X 上运行 DeepSeek V4 Flash');
  assert.equal(
    first.link,
    'https://aihot.virxact.com/items/cmseo63z710lvro2eblsf93az'
  );
  assert.equal(first.description, '正文摘要 🔗 阅读原文');
  assert.equal(
    first.content,
    '<p>正文摘要</p><p>🔗 <a href="https://example.com/x">阅读原文</a></p>'
  );
  assert.equal(first.publishedAt, '2026-08-04T12:56:45.000Z');
  assert.equal(first.image, null);

  assert.equal(items[1].publishedAt, null);
});

test('parseAiHotFeed 跳过非 http(s) 链接条目，防危险协议入库', () => {
  const items = parseAiHotFeed(SAMPLE_XML);
  assert.equal(items.length, 2);
  assert.ok(items.every((item) => item.link.startsWith('https://')));
});

test('isHttpUrl 只接受 http/https', () => {
  assert.equal(isHttpUrl('https://a.com/x'), true);
  assert.equal(isHttpUrl('http://a.com/x'), true);
  assert.equal(isHttpUrl('javascript:alert(1)'), false);
  assert.equal(isHttpUrl('data:text/html,x'), false);
  assert.equal(isHttpUrl('file:///etc/passwd'), false);
  assert.equal(isHttpUrl('ftp://a.com/x'), false);
  assert.equal(isHttpUrl(''), false);
});

test('aiHotSlug 由 link 确定性生成且唯一', () => {
  assert.equal(
    aiHotSlug('https://aihot.virxact.com/items/a'),
    aiHotSlug('https://aihot.virxact.com/items/a')
  );
  assert.notEqual(
    aiHotSlug('https://aihot.virxact.com/items/a'),
    aiHotSlug('https://aihot.virxact.com/items/b')
  );
  assert.match(
    aiHotSlug('https://aihot.virxact.com/items/a'),
    /^ai-hot-[0-9a-f]{32}$/
  );
});

test('stripHtml 去标签与实体，保留文本', () => {
  assert.equal(stripHtml('<p>a</p><p>b</p>'), 'a b');
  assert.equal(stripHtml('a&amp;b'), 'a&b');
});

test('无效 XML 返回空数组，不抛错', () => {
  assert.deepEqual(parseAiHotFeed('<not-xml'), []);
  assert.deepEqual(parseAiHotFeed(''), []);
});
