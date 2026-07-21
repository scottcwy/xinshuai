import { usePublicConfig } from '@/hooks/use-public-config';
import { LearningStatusCard } from '@/components/staraigc/learning-status-card';

const learningStatusCopy = {
  title: '实时学习动态',
  description: '此刻正在浮光AIGC中学习与探索的同行者',
  liveLabel: '实时',
  activeLabel: '正在学习',
  onlineLabel: '当前在线',
  shareLabel: '学习占比',
  browsingLabel: '在线浏览',
  signalTitle: '近 60 分钟活跃趋势',
  signalDescription: '基于当前在线状态生成的实时学习信号',
  compositionTitle: '当前会话构成',
  compositionDescription: '学习用户与其他在线访客的实时比例',
};

const windowControls = ['close', 'minimize', 'maximize'] as const;
const productMetricLabels = ['用户', '视频量', '学院', '工作流'] as const;

export function LearningStatusSection() {
  const configQuery = usePublicConfig();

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
            activeLearners={configQuery.data?.learning_active_count ?? 1284}
            onlineUsers={configQuery.data?.learning_online_count ?? 3672}
            copy={learningStatusCopy}
            metricLabels={productMetricLabels}
            loading={configQuery.isLoading}
            className="staraigc-learning-window__panel rounded-none bg-[var(--staraigc-learning-surface)] shadow-none ring-0"
          />
        </div>
      </div>
    </section>
  );
}
