import {
  usePublicSiteConfig,
  type PublicHomeContent,
} from '@/lib/staraigc-public-content';
import { LearningStatusCard } from '@/components/staraigc/learning-status-card';

const windowControls = ['close', 'minimize', 'maximize'] as const;

export function LearningStatusSection({
  copy,
}: {
  copy: PublicHomeContent['learning'];
}) {
  const siteConfig = usePublicSiteConfig();

  // 数值由 admin 站点配置维护；未配置（在线为 0）时不渲染，避免展示空数据。
  const online = siteConfig.data?.learningOnlineCount ?? 0;
  const active = siteConfig.data?.learningActiveCount ?? 0;
  if (!siteConfig.data || online <= 0) return null;

  return (
    <section
      aria-label="浮光AIGC实时学习动态"
      className="relative pb-16 sm:pb-24"
    >
      <div className="staraigc-container relative">
        <span aria-hidden="true" className="staraigc-learning-window__glow" />
        <div className="staraigc-learning-window">
          <div className="staraigc-learning-window__chrome" aria-hidden="true">
            <div className="staraigc-learning-window__controls">
              {windowControls.map((control) => (
                <span
                  key={control}
                  data-control={control}
                  className="staraigc-learning-window__control"
                />
              ))}
            </div>
          </div>

          <LearningStatusCard
            activeLearners={active}
            onlineUsers={online}
            copy={copy}
            className="staraigc-learning-window__panel rounded-none bg-[var(--staraigc-learning-surface)] shadow-none ring-0"
          />
        </div>
      </div>
    </section>
  );
}
