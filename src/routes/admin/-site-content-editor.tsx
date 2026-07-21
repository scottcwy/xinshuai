import { useEffect } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation } from '@tanstack/react-query';
import { Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { ApiError, apiPut } from '@/lib/api-client';
import {
  AdminConflictState,
  AdminErrorState,
} from '@/components/admin/admin-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

import { MediaAssetControl } from './-media-asset-picker';
import {
  homeContentDraftSchema,
  normalizeHomeContentDraft,
  normalizeSiteConfigDraft,
  siteConfigDraftSchema,
  type HomeContentBusiness,
  type HomeContentDraft,
  type HomeContentFaqItem,
  type HomeContentHero,
  type HomeContentPrinciple,
  type SiteConfigDraft,
  type SiteConfigInquiryService,
  type SiteContentAction,
  type SiteContentDocument,
  type SiteContentKey,
} from './-site-content-types';

type DraftDocument = Pick<SiteContentDocument, 'draft' | 'version'>;

function endpoint(key: SiteContentKey) {
  return `/api/admin/site-content/${encodeURIComponent(key)}/draft`;
}

function removeAt<T>(items: T[], index: number) {
  return items.slice(0, index).concat(items.slice(index + 1));
}

function updateAt<T>(items: T[], index: number, value: T) {
  return items.map((item, itemIndex) => (itemIndex === index ? value : item));
}

function nextUniqueId(prefix: string, ids: readonly string[]) {
  const existing = new Set(ids);
  let index = 1;
  while (existing.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function TextInput({
  id,
  label,
  value,
  onChange,
  disabled,
  type = 'text',
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  type?: string;
  placeholder?: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        type={type}
        placeholder={placeholder}
      />
    </Field>
  );
}

function LongTextInput({
  id,
  label,
  value,
  onChange,
  disabled,
  rows = 3,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  rows?: number;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        rows={rows}
      />
    </Field>
  );
}

function NumberInput({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled: boolean;
}) {
  return (
    <TextInput
      id={id}
      label={label}
      type="number"
      value={String(value)}
      onChange={(next) => onChange(Number(next) || 0)}
      disabled={disabled}
    />
  );
}

function ActionEditor({
  id,
  title,
  action,
  onChange,
  disabled,
}: {
  id: string;
  title: string;
  action: SiteContentAction;
  onChange: (value: SiteContentAction) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-3 rounded-md border p-3">
      <p className="text-sm font-medium">{title}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput
          id={`${id}-label`}
          label="按钮文案"
          value={action.label}
          onChange={(label) => onChange({ ...action, label })}
          disabled={disabled}
        />
        <TextInput
          id={`${id}-href`}
          label="链接"
          value={action.href}
          onChange={(href) => onChange({ ...action, href })}
          disabled={disabled}
          placeholder="/contact 或 https://..."
        />
      </div>
    </div>
  );
}

function SaveFeedback({
  error,
  pending,
  onRetry,
  onReload,
}: {
  error: Error | null;
  pending: boolean;
  onRetry: () => void;
  onReload: () => void;
}) {
  if (!error) return null;
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        compact
        message={error.message}
        onReload={onReload}
        retrying={pending}
      />
    );
  }
  return (
    <AdminErrorState
      compact
      error={error}
      onRetry={onRetry}
      retrying={pending}
      title="草稿保存失败"
    />
  );
}

function EditorFooter({
  canWrite,
  pending,
}: {
  canWrite: boolean;
  pending: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground text-xs">
        只保存固定字段，HTML、组件、CSS 和自定义路由不会提交。
      </p>
      <Button type="submit" disabled={!canWrite || pending}>
        <Save className="size-4" />
        {pending ? '保存中' : '保存草稿'}
      </Button>
    </div>
  );
}

export function SiteContentDraftEditor({
  contentKey,
  document,
  canWrite,
  onSaved,
  onReload,
}: {
  contentKey: 'site-config';
  document: DraftDocument;
  canWrite: boolean;
  onSaved: () => void;
  onReload: () => void;
}) {
  const form = useForm({
    defaultValues: { content: normalizeSiteConfigDraft(document.draft) },
    validators: {
      onSubmit: z.object({ content: siteConfigDraftSchema }),
    },
    onSubmitInvalid: () => toast.error('请检查固定字段后再保存'),
    onSubmit: async ({ value }) => {
      await saveMutation.mutateAsync({
        version: document.version,
        content: value.content,
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (input: { version: number; content: SiteConfigDraft }) =>
      apiPut(
        `/api/admin/site-content/${encodeURIComponent(contentKey)}/draft`,
        input
      ),
    onSuccess: () => {
      toast.success('站点配置草稿已保存');
      onSaved();
    },
  });

  useEffect(() => {
    form.reset({ content: normalizeSiteConfigDraft(document.draft) });
    saveMutation.reset();
  }, [document.version]);

  function retryLastWrite() {
    if (saveMutation.variables) saveMutation.mutate(saveMutation.variables);
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <SaveFeedback
        error={saveMutation.error}
        pending={saveMutation.isPending}
        onRetry={retryLastWrite}
        onReload={onReload}
      />
      <form.Field name="content">
        {(field) => {
          const content = field.state.value;
          const update = (patch: Partial<SiteConfigDraft>) =>
            field.handleChange({ ...content, ...patch });
          return (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextInput
                  id="site-config-brand-name"
                  label="品牌名称"
                  value={content.brandName}
                  onChange={(brandName) => update({ brandName })}
                  disabled={!canWrite || saveMutation.isPending}
                />
                <TextInput
                  id="site-config-footer-text"
                  label="页脚文案"
                  value={content.footerText}
                  onChange={(footerText) => update({ footerText })}
                  disabled={!canWrite || saveMutation.isPending}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextInput
                  id="site-config-contact-email"
                  label="联系邮箱"
                  type="email"
                  value={content.contactEmail}
                  onChange={(contactEmail) => update({ contactEmail })}
                  disabled={!canWrite || saveMutation.isPending}
                />
                <TextInput
                  id="site-config-contact-phone"
                  label="联系电话"
                  value={content.contactPhone ?? ''}
                  onChange={(contactPhone) =>
                    update({ contactPhone: contactPhone || null })
                  }
                  disabled={!canWrite || saveMutation.isPending}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextInput
                  id="site-config-address"
                  label="地址"
                  value={content.address ?? ''}
                  onChange={(address) => update({ address: address || null })}
                  disabled={!canWrite || saveMutation.isPending}
                />
                <MediaAssetControl
                  id="site-config-logo-asset-id"
                  label="Logo 图片资产"
                  value={content.logoImageAssetId}
                  onChange={(logoImageAssetId) => update({ logoImageAssetId })}
                  kind="image"
                  disabled={!canWrite || saveMutation.isPending}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextInput
                  id="site-config-icp-number"
                  label="ICP备案号"
                  value={content.icpNumber ?? ''}
                  onChange={(icpNumber) =>
                    update({ icpNumber: icpNumber || null })
                  }
                  disabled={!canWrite || saveMutation.isPending}
                />
                <TextInput
                  id="site-config-icp-url"
                  label="ICP备案链接"
                  value={content.icpUrl ?? ''}
                  onChange={(icpUrl) => update({ icpUrl: icpUrl || null })}
                  disabled={!canWrite || saveMutation.isPending}
                  placeholder="https://beian.miit.gov.cn/..."
                />
              </div>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle className="text-base">留言服务</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      update({
                        inquiryServices: [
                          ...content.inquiryServices,
                          {
                            id: nextUniqueId(
                              'service',
                              content.inquiryServices.map((item) => item.id)
                            ),
                            label: '留言服务',
                            sortOrder: content.inquiryServices.length,
                          },
                        ],
                      })
                    }
                    disabled={
                      !canWrite ||
                      saveMutation.isPending ||
                      content.inquiryServices.length >= 20
                    }
                  >
                    <Plus className="size-4" />
                    添加服务
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {content.inquiryServices.map((service, index) => (
                    <div
                      key={`${service.id}-${index}`}
                      className="grid gap-3 rounded-md border p-3 sm:grid-cols-[1fr_1fr_100px_auto]"
                    >
                      <TextInput
                        id={`site-config-service-${index}-id`}
                        label="服务 ID"
                        value={service.id}
                        onChange={(id) =>
                          update({
                            inquiryServices: updateAt(
                              content.inquiryServices,
                              index,
                              {
                                ...service,
                                id,
                              }
                            ),
                          })
                        }
                        disabled={!canWrite || saveMutation.isPending}
                      />
                      <TextInput
                        id={`site-config-service-${index}-label`}
                        label="展示名称"
                        value={service.label}
                        onChange={(label) =>
                          update({
                            inquiryServices: updateAt(
                              content.inquiryServices,
                              index,
                              {
                                ...service,
                                label,
                              }
                            ),
                          })
                        }
                        disabled={!canWrite || saveMutation.isPending}
                      />
                      <NumberInput
                        id={`site-config-service-${index}-sort-order`}
                        label="排序"
                        value={service.sortOrder}
                        onChange={(sortOrder) =>
                          update({
                            inquiryServices: updateAt(
                              content.inquiryServices,
                              index,
                              {
                                ...service,
                                sortOrder,
                              }
                            ),
                          })
                        }
                        disabled={!canWrite || saveMutation.isPending}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 self-end"
                        onClick={() =>
                          update({
                            inquiryServices: removeAt(
                              content.inquiryServices,
                              index
                            ),
                          })
                        }
                        disabled={
                          !canWrite ||
                          saveMutation.isPending ||
                          content.inquiryServices.length <= 1
                        }
                        aria-label={`删除留言服务 ${index + 1}`}
                        title="删除留言服务"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          );
        }}
      </form.Field>
      {!canWrite && (
        <p className="text-muted-foreground text-sm">
          当前账号没有 site-content.write，表单仅可查看。
        </p>
      )}
      <EditorFooter canWrite={canWrite} pending={saveMutation.isPending} />
    </form>
  );
}

export function HomeContentDraftEditor({
  contentKey,
  document,
  canWrite,
  onSaved,
  onReload,
}: {
  contentKey: 'home-content';
  document: DraftDocument;
  canWrite: boolean;
  onSaved: () => void;
  onReload: () => void;
}) {
  const form = useForm({
    defaultValues: { content: normalizeHomeContentDraft(document.draft) },
    validators: {
      onSubmit: z.object({ content: homeContentDraftSchema }),
    },
    onSubmitInvalid: () => toast.error('请检查固定字段后再保存'),
    onSubmit: async ({ value }) => {
      await saveMutation.mutateAsync({
        version: document.version,
        content: value.content,
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (input: { version: number; content: HomeContentDraft }) =>
      apiPut(
        `/api/admin/site-content/${encodeURIComponent(contentKey)}/draft`,
        input
      ),
    onSuccess: () => {
      toast.success('首页内容草稿已保存');
      onSaved();
    },
  });

  useEffect(() => {
    form.reset({ content: normalizeHomeContentDraft(document.draft) });
    saveMutation.reset();
  }, [document.version]);

  function retryLastWrite() {
    if (saveMutation.variables) saveMutation.mutate(saveMutation.variables);
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <SaveFeedback
        error={saveMutation.error}
        pending={saveMutation.isPending}
        onRetry={retryLastWrite}
        onReload={onReload}
      />
      <form.Field name="content">
        {(field) => {
          const content = field.state.value;
          const disabled = !canWrite || saveMutation.isPending;
          return (
            <div className="space-y-5">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">首屏区</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextInput
                      id="home-hero-eyebrow"
                      label="眉题"
                      value={content.hero.eyebrow}
                      onChange={(eyebrow) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, eyebrow },
                        })
                      }
                      disabled={disabled}
                    />
                    <TextInput
                      id="home-hero-positioning"
                      label="定位"
                      value={content.hero.positioning}
                      onChange={(positioning) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, positioning },
                        })
                      }
                      disabled={disabled}
                    />
                    <TextInput
                      id="home-hero-title"
                      label="标题"
                      value={content.hero.title}
                      onChange={(title) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, title },
                        })
                      }
                      disabled={disabled}
                    />
                    <TextInput
                      id="home-hero-accent"
                      label="强调文案"
                      value={content.hero.accent}
                      onChange={(accent) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, accent },
                        })
                      }
                      disabled={disabled}
                    />
                    <TextInput
                      id="home-hero-outline"
                      label="描边文案"
                      value={content.hero.outline}
                      onChange={(outline) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, outline },
                        })
                      }
                      disabled={disabled}
                    />
                    <TextInput
                      id="home-hero-note"
                      label="补充说明"
                      value={content.hero.note}
                      onChange={(note) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, note },
                        })
                      }
                      disabled={disabled}
                    />
                  </div>
                  <LongTextInput
                    id="home-hero-description"
                    label="说明"
                    value={content.hero.description}
                    onChange={(description) =>
                      field.handleChange({
                        ...content,
                        hero: { ...content.hero, description },
                      })
                    }
                    disabled={disabled}
                    rows={3}
                  />
                  <MediaAssetControl
                    id="home-hero-image-asset-id"
                    label="Hero 图片资产"
                    value={content.hero.imageAssetId}
                    onChange={(imageAssetId) =>
                      field.handleChange({
                        ...content,
                        hero: { ...content.hero, imageAssetId },
                      })
                    }
                    kind="image"
                    disabled={disabled}
                  />
                  <div className="grid gap-4 xl:grid-cols-2">
                    <ActionEditor
                      id="home-hero-primary"
                      title="主按钮"
                      action={content.hero.primaryAction}
                      onChange={(primaryAction) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, primaryAction },
                        })
                      }
                      disabled={disabled}
                    />
                    <ActionEditor
                      id="home-hero-secondary"
                      title="次按钮"
                      action={content.hero.secondaryAction}
                      onChange={(secondaryAction) =>
                        field.handleChange({
                          ...content,
                          hero: { ...content.hero, secondaryAction },
                        })
                      }
                      disabled={disabled}
                    />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle className="text-base">工作方式</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      field.handleChange({
                        ...content,
                        company: {
                          ...content.company,
                          principles: [
                            ...content.company.principles,
                            {
                              id: nextUniqueId(
                                'principle',
                                content.company.principles.map(
                                  (item) => item.id
                                )
                              ),
                              title: '原则',
                              description: '说明',
                              sortOrder: content.company.principles.length,
                            },
                          ],
                        },
                      })
                    }
                    disabled={
                      disabled || content.company.principles.length >= 6
                    }
                  >
                    <Plus className="size-4" /> 添加原则
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextInput
                      id="home-company-label"
                      label="眉题"
                      value={content.company.label}
                      onChange={(label) =>
                        field.handleChange({
                          ...content,
                          company: { ...content.company, label },
                        })
                      }
                      disabled={disabled}
                    />
                    <TextInput
                      id="home-company-title"
                      label="标题"
                      value={content.company.title}
                      onChange={(title) =>
                        field.handleChange({
                          ...content,
                          company: { ...content.company, title },
                        })
                      }
                      disabled={disabled}
                    />
                  </div>
                  <LongTextInput
                    id="home-company-description"
                    label="说明"
                    value={content.company.description}
                    onChange={(description) =>
                      field.handleChange({
                        ...content,
                        company: { ...content.company, description },
                      })
                    }
                    disabled={disabled}
                  />
                  <div className="space-y-3">
                    {content.company.principles.map((principle, index) => (
                      <PrincipleEditor
                        key={`${principle.id}-${index}`}
                        item={principle}
                        index={index}
                        items={content.company.principles}
                        disabled={disabled}
                        onChange={(principles) =>
                          field.handleChange({
                            ...content,
                            company: { ...content.company, principles },
                          })
                        }
                      />
                    ))}
                  </div>
                </CardContent>
              </Card>

              <RepeatableBusinessEditor
                content={content}
                disabled={disabled}
                onChange={(businesses) =>
                  field.handleChange({ ...content, businesses })
                }
              />
              <RepeatableFaqEditor
                content={content}
                disabled={disabled}
                onChange={(faq) => field.handleChange({ ...content, faq })}
              />
              <CtaEditor
                content={content}
                disabled={disabled}
                onChange={(cta) => field.handleChange({ ...content, cta })}
              />
            </div>
          );
        }}
      </form.Field>
      {!canWrite && (
        <p className="text-muted-foreground text-sm">
          当前账号没有 site-content.write，表单仅可查看。
        </p>
      )}
      <EditorFooter canWrite={canWrite} pending={saveMutation.isPending} />
    </form>
  );
}

function PrincipleEditor({
  item,
  index,
  items,
  disabled,
  onChange,
}: {
  item: HomeContentPrinciple;
  index: number;
  items: HomeContentPrinciple[];
  disabled: boolean;
  onChange: (items: HomeContentPrinciple[]) => void;
}) {
  return (
    <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-[1fr_1fr_100px_auto]">
      <TextInput
        id={`home-principle-${index}-id`}
        label="ID"
        value={item.id}
        onChange={(id) => onChange(updateAt(items, index, { ...item, id }))}
        disabled={disabled}
      />
      <TextInput
        id={`home-principle-${index}-title`}
        label="标题"
        value={item.title}
        onChange={(title) =>
          onChange(updateAt(items, index, { ...item, title }))
        }
        disabled={disabled}
      />
      <NumberInput
        id={`home-principle-${index}-sort-order`}
        label="排序"
        value={item.sortOrder}
        onChange={(sortOrder) =>
          onChange(updateAt(items, index, { ...item, sortOrder }))
        }
        disabled={disabled}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 self-end"
        onClick={() => onChange(removeAt(items, index))}
        disabled={disabled || items.length <= 1}
        aria-label={`删除原则 ${index + 1}`}
        title="删除原则"
      >
        <Trash2 className="size-3.5" />
      </Button>
      <div className="sm:col-span-4">
        <LongTextInput
          id={`home-principle-${index}-description`}
          label="说明"
          value={item.description}
          onChange={(description) =>
            onChange(updateAt(items, index, { ...item, description }))
          }
          disabled={disabled}
        />
      </div>
    </div>
  );
}

function RepeatableBusinessEditor({
  content,
  disabled,
  onChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (items: HomeContentBusiness[]) => void;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">业务服务</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange([
              ...content.businesses,
              {
                id: nextUniqueId(
                  'business',
                  content.businesses.map((item) => item.id)
                ),
                title: '业务服务',
                description: '说明',
                detail: '服务细节',
                href: '/portfolio',
                actionLabel: '查看案例',
                sortOrder: content.businesses.length,
              },
            ])
          }
          disabled={disabled || content.businesses.length >= 8}
        >
          <Plus className="size-4" /> 添加业务
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {content.businesses.map((business, index) => (
          <div
            key={`${business.id}-${index}`}
            className="space-y-3 rounded-md border p-3"
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <TextInput
                id={`home-business-${index}-id`}
                label="ID"
                value={business.id}
                onChange={(id) =>
                  onChange(
                    updateAt(content.businesses, index, { ...business, id })
                  )
                }
                disabled={disabled}
              />
              <TextInput
                id={`home-business-${index}-title`}
                label="标题"
                value={business.title}
                onChange={(title) =>
                  onChange(
                    updateAt(content.businesses, index, { ...business, title })
                  )
                }
                disabled={disabled}
              />
              <TextInput
                id={`home-business-${index}-detail`}
                label="细节"
                value={business.detail}
                onChange={(detail) =>
                  onChange(
                    updateAt(content.businesses, index, { ...business, detail })
                  )
                }
                disabled={disabled}
              />
              <NumberInput
                id={`home-business-${index}-sort-order`}
                label="排序"
                value={business.sortOrder}
                onChange={(sortOrder) =>
                  onChange(
                    updateAt(content.businesses, index, {
                      ...business,
                      sortOrder,
                    })
                  )
                }
                disabled={disabled}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <LongTextInput
                id={`home-business-${index}-description`}
                label="说明"
                value={business.description}
                onChange={(description) =>
                  onChange(
                    updateAt(content.businesses, index, {
                      ...business,
                      description,
                    })
                  )
                }
                disabled={disabled}
              />
              <div className="space-y-3">
                <TextInput
                  id={`home-business-${index}-href`}
                  label="链接"
                  value={business.href}
                  onChange={(href) =>
                    onChange(
                      updateAt(content.businesses, index, { ...business, href })
                    )
                  }
                  disabled={disabled}
                />
                <TextInput
                  id={`home-business-${index}-action-label`}
                  label="按钮文案"
                  value={business.actionLabel}
                  onChange={(actionLabel) =>
                    onChange(
                      updateAt(content.businesses, index, {
                        ...business,
                        actionLabel,
                      })
                    )
                  }
                  disabled={disabled}
                />
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(removeAt(content.businesses, index))}
              disabled={disabled || content.businesses.length <= 1}
            >
              <Trash2 className="size-3.5" /> 删除业务
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function RepeatableFaqEditor({
  content,
  disabled,
  onChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (faq: HomeContentDraft['faq']) => void;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">合作问答</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({
              ...content.faq,
              items: [
                ...content.faq.items,
                {
                  id: nextUniqueId(
                    'faq',
                    content.faq.items.map((item) => item.id)
                  ),
                  question: '合作问题',
                  answer: '回答',
                  sortOrder: content.faq.items.length,
                },
              ],
            })
          }
          disabled={disabled || content.faq.items.length >= 20}
        >
          <Plus className="size-4" /> 添加问答
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="home-faq-label"
            label="眉题"
            value={content.faq.label}
            onChange={(label) => onChange({ ...content.faq, label })}
            disabled={disabled}
          />
          <TextInput
            id="home-faq-title"
            label="标题"
            value={content.faq.title}
            onChange={(title) => onChange({ ...content.faq, title })}
            disabled={disabled}
          />
        </div>
        <LongTextInput
          id="home-faq-description"
          label="说明"
          value={content.faq.description}
          onChange={(description) => onChange({ ...content.faq, description })}
          disabled={disabled}
        />
        {content.faq.items.map((item, index) => (
          <FaqItemEditor
            key={`${item.id}-${index}`}
            item={item}
            index={index}
            items={content.faq.items}
            disabled={disabled}
            onChange={(items) => onChange({ ...content.faq, items })}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function FaqItemEditor({
  item,
  index,
  items,
  disabled,
  onChange,
}: {
  item: HomeContentFaqItem;
  index: number;
  items: HomeContentFaqItem[];
  disabled: boolean;
  onChange: (items: HomeContentFaqItem[]) => void;
}) {
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_100px_auto]">
        <TextInput
          id={`home-faq-${index}-id`}
          label="ID"
          value={item.id}
          onChange={(id) => onChange(updateAt(items, index, { ...item, id }))}
          disabled={disabled}
        />
        <TextInput
          id={`home-faq-${index}-question`}
          label="问题"
          value={item.question}
          onChange={(question) =>
            onChange(updateAt(items, index, { ...item, question }))
          }
          disabled={disabled}
        />
        <NumberInput
          id={`home-faq-${index}-sort-order`}
          label="排序"
          value={item.sortOrder}
          onChange={(sortOrder) =>
            onChange(updateAt(items, index, { ...item, sortOrder }))
          }
          disabled={disabled}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 self-end"
          onClick={() => onChange(removeAt(items, index))}
          disabled={disabled}
          aria-label={`删除问答 ${index + 1}`}
          title="删除问答"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <LongTextInput
        id={`home-faq-${index}-answer`}
        label="回答"
        value={item.answer}
        onChange={(answer) =>
          onChange(updateAt(items, index, { ...item, answer }))
        }
        disabled={disabled}
        rows={4}
      />
    </div>
  );
}

function CtaEditor({
  content,
  disabled,
  onChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (cta: HomeContentDraft['cta']) => void;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">行动号召区</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({
              ...content.cta,
              notes: [...content.cta.notes, '补充说明'],
            })
          }
          disabled={disabled || content.cta.notes.length >= 6}
        >
          <Plus className="size-4" /> 添加说明
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="home-cta-label"
            label="眉题"
            value={content.cta.label}
            onChange={(label) => onChange({ ...content.cta, label })}
            disabled={disabled}
          />
          <TextInput
            id="home-cta-title"
            label="标题"
            value={content.cta.title}
            onChange={(title) => onChange({ ...content.cta, title })}
            disabled={disabled}
          />
        </div>
        <LongTextInput
          id="home-cta-description"
          label="说明"
          value={content.cta.description}
          onChange={(description) => onChange({ ...content.cta, description })}
          disabled={disabled}
        />
        <ActionEditor
          id="home-cta-action"
          title="CTA 按钮"
          action={content.cta.action}
          onChange={(action) => onChange({ ...content.cta, action })}
          disabled={disabled}
        />
        <div className="space-y-3">
          {content.cta.notes.map((note, index) => (
            <div key={index} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <TextInput
                  id={`home-cta-note-${index}`}
                  label={`说明 ${index + 1}`}
                  value={note}
                  onChange={(next) =>
                    onChange({
                      ...content.cta,
                      notes: updateAt(content.cta.notes, index, next),
                    })
                  }
                  disabled={disabled}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() =>
                  onChange({
                    ...content.cta,
                    notes: removeAt(content.cta.notes, index),
                  })
                }
                disabled={disabled}
                aria-label={`删除 CTA 说明 ${index + 1}`}
                title="删除说明"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
