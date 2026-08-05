import { XMLParser } from 'fast-xml-parser';

import { md5 } from '@/lib/hash';

export const AI_HOT_SLUG_PREFIX = 'ai-hot-';

export interface AiHotFeedItem {
  title: string;
  /** 纯文本摘要（去 HTML 标签） */
  description: string;
  /** 原始 HTML 摘要（含原文入口），写入 post.content */
  content: string;
  link: string;
  image: string | null;
  /** 原始 pubDate 无效或缺失时为 null，由写入方回退到当前时间 */
  publishedAt: string | null;
}

/** slug 由 link 确定性生成：ai-hot-<md5(link)>，保证唯一且可判重。 */
export function aiHotSlug(link: string): string {
  return `${AI_HOT_SLUG_PREFIX}${md5(link)}`;
}

/** 只接受 http/https 链接，防 javascript:/data:/file: 等危险协议入库。
 * 前端 ai-news-board.tsx 有同逻辑二次校验（双保险），改动需两端同步。 */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function firstText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return null;
}

function attributeUrl(value: unknown): string | null {
  const url =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)['@_url']
      : undefined;
  return typeof url === 'string' ? url : null;
}

/**
 * 解析 AI HOT RSS（RSS 2.0）。结构不匹配或 XML 无效时返回空数组，
 * 由调用方决定失败降级（不写任何数据）。
 */
export function parseAiHotFeed(xml: string): AiHotFeedItem[] {
  let parsed: unknown;
  try {
    parsed = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      isArray: (name) => name === 'item',
    }).parse(xml);
  } catch {
    return [];
  }

  const channel = (parsed as any)?.rss?.channel;
  const items = Array.isArray(channel?.item) ? channel.item : [];
  const result: AiHotFeedItem[] = [];

  for (const raw of items) {
    const title = firstText(raw?.title);
    const link = firstText(raw?.link);
    if (!title || !link || !isHttpUrl(link)) continue;

    const description = firstText(raw?.description) ?? '';
    const pubDate = firstText(raw?.pubDate);
    let publishedAt: string | null = null;
    if (pubDate) {
      const date = new Date(pubDate);
      if (!Number.isNaN(date.getTime())) publishedAt = date.toISOString();
    }

    result.push({
      title,
      description: stripHtml(description),
      content: description,
      link,
      image:
        attributeUrl(raw?.enclosure) ?? attributeUrl(raw?.['media:content']),
      publishedAt,
    });
  }
  return result;
}
