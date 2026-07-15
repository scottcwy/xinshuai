import { envConfigs } from '@/config';
import { getLocale, locales, localizeUrl } from '@/paraglide/runtime.js';

export function staraigcHead(path: string, title: string, description: string) {
  const locale = getLocale();
  const href = (targetLocale: string) =>
    localizeUrl(`${envConfigs.app_url}${path}`, {
      locale: targetLocale as (typeof locales)[number],
    }).href;
  return {
    meta: [{ title }, { name: 'description', content: description }],
    links: [
      { rel: 'canonical', href: href(locale) },
      ...locales.map((targetLocale) => ({
        rel: 'alternate',
        hrefLang: targetLocale,
        href: href(targetLocale),
      })),
      { rel: 'alternate', hrefLang: 'x-default', href: href('en') },
    ],
  };
}
