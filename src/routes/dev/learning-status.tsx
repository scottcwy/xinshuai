import { useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';

import { usePublicConfig } from '@/hooks/use-public-config';
import {
  calculateLearningShare,
  LearningStatusCard,
  parseLearningCount,
  type LearningStatusCopy,
} from '@/components/staraigc/learning-status-card';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';

const copy: LearningStatusCopy = {
  title: '实时学习状态',
  description: '站内学习与访问活跃度的实时状态摘要',
  liveLabel: '实时',
  activeLabel: '正在学习',
  onlineLabel: '当前在线',
  shareLabel: '在线用户学习占比',
  browsingLabel: '在线浏览',
  signalTitle: '实时活跃信号',
  signalDescription: '基于当前在线状态生成的 60 分钟动态信号视图',
  compositionTitle: '当前会话构成',
  compositionDescription: '学习用户与其他在线访客的实时比例',
  syncLabel: '已同步最新配置',
  footer: '数据由后台公开配置提供',
};

function LearningStatusPlayground() {
  const configQuery = usePublicConfig();
  const [activeInput, setActiveInput] = useState('1284');
  const [onlineInput, setOnlineInput] = useState('3672');

  useEffect(() => {
    if (!configQuery.data) return;
    setActiveInput(configQuery.data.learning_active_count || '1284');
    setOnlineInput(configQuery.data.learning_online_count || '3672');
  }, [configQuery.data]);

  return (
    <main className="staraigc-page dark text-foreground min-h-screen px-4 py-8 sm:px-6 lg:py-12">
      <div className="mx-auto grid w-full max-w-[90rem] items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-[#8d83ff]">
              Component playground
            </span>
            <h1 className="text-2xl font-semibold">实时学习数据面板</h1>
          </div>

          <LearningStatusCard
            activeLearners={activeInput}
            onlineUsers={onlineInput}
            copy={copy}
            loading={configQuery.isLoading}
          />
        </section>

        <Card className="2xl:sticky 2xl:top-6">
          <CardHeader>
            <CardTitle>预览数据</CardTitle>
            <CardDescription>输入仅影响当前调试页面。</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="learning-active-preview">
                  实时学习人数
                </FieldLabel>
                <Input
                  id="learning-active-preview"
                  type="number"
                  min={0}
                  step={1}
                  value={activeInput}
                  onChange={(event) => setActiveInput(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="learning-online-preview">
                  当前在线人数
                </FieldLabel>
                <Input
                  id="learning-online-preview"
                  type="number"
                  min={0}
                  step={1}
                  value={onlineInput}
                  onChange={(event) => setOnlineInput(event.target.value)}
                />
                <FieldDescription>
                  当前学习占比约为{' '}
                  {configQuery.isLoading
                    ? '--'
                    : `${calculateLearningShare(
                        parseLearningCount(activeInput),
                        parseLearningCount(onlineInput)
                      ).toFixed(1)}%`}
                </FieldDescription>
              </Field>
              <Button
                type="button"
                variant="outline"
                onClick={() => configQuery.refetch()}
                disabled={configQuery.isFetching}
              >
                <RefreshCw data-icon="inline-start" />
                {configQuery.isFetching ? '读取中' : '重新载入后台数据'}
              </Button>
            </FieldGroup>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

export const Route = createFileRoute('/dev/learning-status')({
  head: () => ({
    meta: [{ title: 'Learning Status Playground' }],
  }),
  component: LearningStatusPlayground,
});
