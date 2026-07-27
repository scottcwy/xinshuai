import { useQuery } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

export type PublicConfig = Record<string, string>;

const loadPublicConfig = createServerFn().handler(async () => {
  const { getPublicConfigs } = await import('@/modules/config/service');
  return getPublicConfigs();
});

// Public runtime config (auth methods, social login ids, …) — shared by
// sign-in/sign-up/forgot-password/google-one-tap/pricing. Deduped and
// cached by react-query.
export function usePublicConfig() {
  return useQuery({
    queryKey: ['public-config'],
    queryFn: () => loadPublicConfig() as Promise<PublicConfig>,
    staleTime: 0,
  });
}
