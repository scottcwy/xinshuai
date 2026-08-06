import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { apiGet, apiPost } from '@/lib/api-client';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import {
  AdminErrorState,
  AdminForbiddenState,
  AdminLoadingState,
  AdminPageHeader,
  AdminReadOnlyNotice,
} from '@/components/admin/admin-state';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

import type {
  AdminConfigSchema,
  AdminCustomConfig,
  AdminSetting,
  AdminSettingGroup,
} from './-settings-types';

const FIXED_QUERY_KEY = ['admin-config'] as const;
const CUSTOM_QUERY_KEY = ['admin-config', 'custom'] as const;

function SettingField({
  setting,
  value,
  disabled,
  onChange,
}: {
  setting: AdminSetting;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const fieldId = `setting-${setting.name}`;
  if (setting.type === 'switch') {
    return (
      <div className="flex min-h-10 items-center justify-between gap-4">
        <Label htmlFor={fieldId}>{setting.title}</Label>
        <Switch
          id={fieldId}
          checked={value === 'true'}
          onCheckedChange={(checked) => onChange(String(checked))}
          disabled={disabled}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={fieldId}>{setting.title}</Label>
      {setting.type === 'textarea' ? (
        <Textarea
          id={fieldId}
          value={value}
          placeholder={setting.placeholder}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
        />
      ) : setting.type === 'select' ? (
        <Select
          value={value || undefined}
          onValueChange={(next) => onChange(next ?? '')}
          disabled={disabled}
        >
          <SelectTrigger id={fieldId} className="w-full">
            <SelectValue placeholder={setting.placeholder ?? '请选择'} />
          </SelectTrigger>
          <SelectContent>
            {(setting.options ?? []).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id={fieldId}
          type={setting.type === 'password' ? 'password' : setting.type}
          value={value}
          placeholder={setting.placeholder}
          min={setting.min}
          step={setting.step}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          autoComplete={
            setting.type === 'password' ? 'new-password' : undefined
          }
        />
      )}
      {setting.tip && (
        <p className="text-muted-foreground text-xs leading-5">{setting.tip}</p>
      )}
    </div>
  );
}

function FixedSettingsGroup({
  group,
  settings,
  values,
  disabled,
  onChange,
}: {
  group: AdminSettingGroup;
  settings: AdminSetting[];
  values: Record<string, string>;
  disabled: boolean;
  onChange: (name: string, value: string) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{group.title}</CardTitle>
        {group.description && (
          <CardDescription>{group.description}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid max-w-2xl gap-5">
        {settings.map((setting) => (
          <SettingField
            key={setting.name}
            setting={setting}
            value={values[setting.name] ?? setting.defaultValue ?? ''}
            disabled={disabled}
            onChange={(value) => onChange(setting.name, value)}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function AdminSettingsPage() {
  const queryClient = useQueryClient();
  const permissionsQuery = useUserPermissions();
  const canRead =
    permissionsQuery.data?.hasPermission('settings.read') ?? false;
  const canWrite =
    permissionsQuery.data?.hasPermission('settings.write') ?? false;
  const [values, setValues] = useState<Record<string, string>>({});
  const [customConfigs, setCustomConfigs] = useState<AdminCustomConfig[]>([]);

  const schemaQuery = useQuery({
    queryKey: FIXED_QUERY_KEY,
    queryFn: () => apiGet<AdminConfigSchema>('/api/admin/config'),
    enabled: canRead,
    retry: false,
  });
  const customQuery = useQuery({
    queryKey: CUSTOM_QUERY_KEY,
    queryFn: () => apiGet<AdminCustomConfig[]>('/api/admin/config/custom'),
    enabled: canRead,
    retry: false,
  });

  useEffect(() => {
    if (schemaQuery.data) setValues(schemaQuery.data.values);
  }, [schemaQuery.data]);
  useEffect(() => {
    if (customQuery.data) setCustomConfigs(customQuery.data);
  }, [customQuery.data]);

  const groupsByTab = useMemo(() => {
    const result = new Map<string, AdminSettingGroup[]>();
    for (const group of schemaQuery.data?.groups ?? []) {
      result.set(group.tab, [...(result.get(group.tab) ?? []), group]);
    }
    return result;
  }, [schemaQuery.data?.groups]);
  const settingsByGroup = useMemo(() => {
    const result = new Map<string, AdminSetting[]>();
    for (const setting of schemaQuery.data?.settings ?? []) {
      result.set(setting.group, [
        ...(result.get(setting.group) ?? []),
        setting,
      ]);
    }
    return result;
  }, [schemaQuery.data?.settings]);

  const fixedMutation = useMutation({
    mutationFn: () => apiPost('/api/admin/config', values),
    onSuccess: async () => {
      toast.success('固定配置已保存');
      await queryClient.invalidateQueries({ queryKey: FIXED_QUERY_KEY });
    },
  });
  const customMutation = useMutation({
    mutationFn: () =>
      apiPost('/api/admin/config/custom', { configs: customConfigs }),
    onSuccess: async () => {
      toast.success('自定义配置已保存');
      await queryClient.invalidateQueries({ queryKey: CUSTOM_QUERY_KEY });
    },
  });

  const loading =
    permissionsQuery.isPending ||
    (canRead && (schemaQuery.isPending || customQuery.isPending));
  const readError =
    permissionsQuery.error ?? schemaQuery.error ?? customQuery.error;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <AdminPageHeader
        eyebrow="系统管理"
        title="服务配置"
        description="集中管理服务参数；敏感值只显示脱敏结果，写入后留存审计记录。"
      />

      {loading && <AdminLoadingState label="正在加载服务配置" />}
      {readError && (
        <AdminErrorState
          error={readError}
          onRetry={() => {
            void permissionsQuery.refetch();
            void schemaQuery.refetch();
            void customQuery.refetch();
          }}
          retrying={
            permissionsQuery.isFetching ||
            schemaQuery.isFetching ||
            customQuery.isFetching
          }
        />
      )}
      {permissionsQuery.isSuccess && !canRead && <AdminForbiddenState />}
      {permissionsQuery.isSuccess && canRead && !canWrite && (
        <AdminReadOnlyNotice resource="服务配置" />
      )}

      {schemaQuery.data && customQuery.data && (
        <Tabs
          className="flex-col"
          defaultValue={schemaQuery.data.tabs[0]?.name ?? 'custom'}
        >
          <div className="overflow-x-auto pb-1">
            <TabsList className="min-w-max">
              {schemaQuery.data.tabs.map((tab) => (
                <TabsTrigger key={tab.name} value={tab.name}>
                  {tab.title}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          {schemaQuery.data.tabs.map((tab) => (
            <TabsContent key={tab.name} value={tab.name} className="space-y-4">
              {tab.name === 'custom' ? (
                <Card>
                  <CardHeader>
                    <CardTitle>自定义配置</CardTitle>
                    <CardDescription>
                      仅用于没有固定结构的扩展键，不能覆盖已注册或环境变量键。
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {customConfigs.map((item, index) => (
                      <div
                        key={`${index}:${item.key}`}
                        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                      >
                        <Input
                          aria-label={`自定义配置键 ${index + 1}`}
                          placeholder="custom.key"
                          value={item.key}
                          disabled={!canWrite}
                          onChange={(event) =>
                            setCustomConfigs((current) =>
                              current.map((entry, entryIndex) =>
                                entryIndex === index
                                  ? { ...entry, key: event.target.value }
                                  : entry
                              )
                            )
                          }
                        />
                        <Input
                          aria-label={`自定义配置值 ${index + 1}`}
                          placeholder="value"
                          value={item.value}
                          disabled={!canWrite}
                          onChange={(event) =>
                            setCustomConfigs((current) =>
                              current.map((entry, entryIndex) =>
                                entryIndex === index
                                  ? { ...entry, value: event.target.value }
                                  : entry
                              )
                            )
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`删除自定义配置 ${index + 1}`}
                          title="删除"
                          disabled={!canWrite}
                          onClick={() =>
                            setCustomConfigs((current) =>
                              current.filter(
                                (_, entryIndex) => entryIndex !== index
                              )
                            )
                          }
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                    {canWrite && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() =>
                            setCustomConfigs((current) => [
                              ...current,
                              { key: '', value: '' },
                            ])
                          }
                        >
                          <Plus />
                          新增配置
                        </Button>
                        <Button
                          type="button"
                          disabled={customMutation.isPending}
                          onClick={() => customMutation.mutate()}
                        >
                          <Save />
                          {customMutation.isPending ? '保存中' : '保存'}
                        </Button>
                      </div>
                    )}
                    {customMutation.error && (
                      <AdminErrorState
                        compact
                        title="自定义配置保存失败"
                        error={customMutation.error}
                        onRetry={() => customMutation.mutate()}
                        retrying={customMutation.isPending}
                      />
                    )}
                  </CardContent>
                </Card>
              ) : (
                <>
                  {(groupsByTab.get(tab.name) ?? []).map((group) => (
                    <FixedSettingsGroup
                      key={group.name}
                      group={group}
                      settings={settingsByGroup.get(group.name) ?? []}
                      values={values}
                      disabled={!canWrite}
                      onChange={(name, value) =>
                        setValues((current) => ({ ...current, [name]: value }))
                      }
                    />
                  ))}
                  {canWrite && (
                    <Button
                      type="button"
                      disabled={fixedMutation.isPending}
                      onClick={() => fixedMutation.mutate()}
                    >
                      <Save />
                      {fixedMutation.isPending ? '保存中' : '保存固定配置'}
                    </Button>
                  )}
                  {fixedMutation.error && (
                    <AdminErrorState
                      compact
                      title="固定配置保存失败"
                      error={fixedMutation.error}
                      onRetry={() => fixedMutation.mutate()}
                      retrying={fixedMutation.isPending}
                    />
                  )}
                </>
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

export const Route = createFileRoute('/admin/settings')({
  component: AdminSettingsPage,
});
