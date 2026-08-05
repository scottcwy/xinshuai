import { useQuery } from '@tanstack/react-query';

import { apiGet } from '@/lib/api-client';

/**
 * 后端冻结契约：最新一条「今日 AI 资讯」。
 * 接口未合入或返回 404/空时返回 null，调用方整体隐藏展板。
 */
export interface AiHotPost {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  url: string;
}

export function useLatestAiHotPost() {
  return useQuery({
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    queryKey: ['public-ai-hot-post'],
    queryFn: async (): Promise<AiHotPost | null> => {
      try {
        return await apiGet<AiHotPost>('/api/public/ai-hot-post');
      } catch {
        // 接口未合入/暂时不可用时按空数据处理，不阻塞学院页。
        return null;
      }
    },
    retry: false,
  });
}
