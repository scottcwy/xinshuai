import { useQuery } from '@tanstack/react-query';

import { apiGet } from '@/lib/api-client';

import type { AiHotPost } from './use-latest-ai-hot-post';

/** 读取学院展板使用的最新三条「今日 AI 资讯」。 */
export function useLatestAiHotPosts() {
  return useQuery({
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    queryKey: ['public-ai-hot-posts'],
    queryFn: async (): Promise<AiHotPost[]> => {
      try {
        return await apiGet<AiHotPost[]>('/api/public/ai-hot-posts');
      } catch {
        // 接口暂时不可用时按空数据处理，不阻塞学院页。
        return [];
      }
    },
    retry: false,
  });
}
