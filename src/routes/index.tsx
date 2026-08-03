import { createFileRoute } from '@tanstack/react-router';

import { envConfigs } from '@/config';
import { getLocale, locales, localizeUrl } from '@/paraglide/runtime.js';
import { StarAIGCLanding } from '@/blocks/staraigc/landing';

export const Route = createFileRoute('/')({
  loader: () => ({ locale: getLocale() }),
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? 'zh';
    const urlFor = (loc: string) =>
      localizeUrl(`${envConfigs.app_url}/`, { locale: loc as any }).href;
    return {
      meta: [
        { title: '浮光AIGC｜企业 AI 应用落地' },
        {
          name: 'description',
          content:
            '浮光AIGC立足南京，专注 AI 应用落地，帮助企业客户与内容团队将 AI 转化为可执行、可见效的解决方案。',
        },
      ],
      links: [
        { rel: 'canonical', href: urlFor(locale) },
        ...locales.map((loc) => ({
          rel: 'alternate',
          hrefLang: loc,
          href: urlFor(loc),
        })),
        { rel: 'alternate', hrefLang: 'x-default', href: urlFor('zh') },
      ],
    };
  },
  component: StarAIGCLanding,
});
