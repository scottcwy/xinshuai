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
  description: '当前站内学习与访问活跃度',
  liveLabel: '实时',
  activeLabel: '正在学习',
  onlineLabel: '当前在线',
  shareLabel: '在线用户学习占比',
  footer: '数据由后台配置提供',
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
    <main className="dark text-foreground min-h-screen bg-[#09080d] px-4 py-10 sm:px-6 lg:py-16">
      <div className="mx-auto grid w-full max-w-6xl items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-primary text-xs font-semibold uppercase">
              Component playground
            </span>
            <h1 className="text-2xl font-semibold">实时学习数据面板</h1>
          </div>

          <LearningStatusCard
            activeLearners={activeInput}
            onlineUsers={onlineInput}
            copy={copy}
            loading={configQuery.isLoading}
            className="[--border:oklch(0.34_0.025_285)] [--card-foreground:oklch(0.96_0.01_285)] [--card:oklch(0.17_0.018_285)] [--muted-foreground:oklch(0.7_0.025_285)] [--muted:oklch(0.23_0.02_285)] [--primary-foreground:oklch(0.98_0.005_285)] [--primary:oklch(0.69_0.19_286)]"
          />
        </section>

        <Card className="lg:sticky lg:top-6">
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
