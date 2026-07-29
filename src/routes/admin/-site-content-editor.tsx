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
  type HomeContentFeedbackItem,
  type HomeContentHero,
  type HomeContentPrinciple,
  type SiteConfigDraft,
  type SiteConfigFooterColumn,
  type SiteConfigInquiryService,
  type SiteContentAction,
  type SiteContentDocument,
  type SiteContentKey,
  type SiteContentNavLink,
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
        只保存当前页面提供的内容，页面结构和样式不会受到影响。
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
    onSubmitInvalid: () => toast.error('请检查页面内容后再保存'),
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
                <TextInput
                  id="site-config-footer-slogan"
                  label="页脚 Slogan"
                  value={content.footerSlogan}
                  onChange={(footerSlogan) => update({ footerSlogan })}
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
              <div className="space-y-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <NumberInput
                    id="site-config-learning-online-count"
                    label="首页当前在线人数"
                    value={content.learningOnlineCount}
                    onChange={(learningOnlineCount) =>
                      update({ learningOnlineCount })
                    }
                    disabled={!canWrite || saveMutation.isPending}
                  />
                  <NumberInput
                    id="site-config-learning-active-count"
                    label="首页正在学习人数"
                    value={content.learningActiveCount}
                    onChange={(learningActiveCount) =>
                      update({ learningActiveCount })
                    }
                    disabled={!canWrite || saveMutation.isPending}
                  />
                </div>
                <p className="text-muted-foreground text-xs">
                  驱动首页「实时学习动态」区块；在线人数为 0 时隐藏该区块。
                </p>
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
                        label="服务标识"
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
              <NavLinksCard
                id="site-config-nav"
                title="顶部导航"
                links={content.navItems}
                onChange={(navItems) => update({ navItems })}
                disabled={!canWrite || saveMutation.isPending}
                minCount={1}
                maxCount={10}
              />
              <NavLinksCard
                id="site-config-header-menu"
                title="导航下拉菜单"
                links={content.headerMenuItems}
                onChange={(headerMenuItems) => update({ headerMenuItems })}
                disabled={!canWrite || saveMutation.isPending}
                maxCount={8}
              />
              <FooterColumnsEditor
                columns={content.footerColumns}
                onChange={(footerColumns) => update({ footerColumns })}
                disabled={!canWrite || saveMutation.isPending}
              />
            </div>
          );
        }}
      </form.Field>
      {!canWrite && (
        <p className="text-muted-foreground text-sm">
          当前账号没有编辑权限，表单仅可查看。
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
    onSubmitInvalid: () => toast.error('请检查页面内容后再保存'),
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
                onSectionChange={(businessesSection) =>
                  field.handleChange({ ...content, businessesSection })
                }
              />
              <FeaturedCasesEditor
                content={content}
                disabled={disabled}
                onChange={(featuredCases) =>
                  field.handleChange({ ...content, featuredCases })
                }
              />
              <FeedbackEditor
                content={content}
                disabled={disabled}
                onChange={(feedback) =>
                  field.handleChange({ ...content, feedback })
                }
              />
              <LearningCopyEditor
                content={content}
                disabled={disabled}
                onChange={(learning) =>
                  field.handleChange({ ...content, learning })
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
          当前账号没有编辑权限，表单仅可查看。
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
        label="条目标识"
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
  onSectionChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (items: HomeContentBusiness[]) => void;
  onSectionChange: (section: HomeContentDraft['businessesSection']) => void;
}) {
  const section = content.businessesSection;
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
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="home-businesses-section-title"
            label="区块标题"
            value={section.title}
            onChange={(title) => onSectionChange({ ...section, title })}
            disabled={disabled}
          />
          <TextInput
            id="home-businesses-section-accent"
            label="强调文案"
            value={section.accent}
            onChange={(accent) => onSectionChange({ ...section, accent })}
            disabled={disabled}
          />
        </div>
        <LongTextInput
          id="home-businesses-section-description"
          label="区块说明"
          value={section.description}
          onChange={(description) =>
            onSectionChange({ ...section, description })
          }
          disabled={disabled}
        />
        {content.businesses.map((business, index) => (
          <div
            key={`${business.id}-${index}`}
            className="space-y-3 rounded-md border p-3"
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <TextInput
                id={`home-business-${index}-id`}
                label="条目标识"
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
          label="条目标识"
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

function NavLinksCard({
  id,
  title,
  links,
  onChange,
  disabled,
  minCount = 0,
  maxCount,
}: {
  id: string;
  title: string;
  links: SiteContentNavLink[];
  onChange: (links: SiteContentNavLink[]) => void;
  disabled: boolean;
  minCount?: number;
  maxCount: number;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">{title}</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...links, { label: '链接', href: '/' }])}
          disabled={disabled || links.length >= maxCount}
        >
          <Plus className="size-4" /> 添加链接
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {links.map((link, index) => (
          <div
            key={index}
            className="grid gap-3 rounded-md border p-3 sm:grid-cols-[1fr_1fr_auto]"
          >
            <TextInput
              id={`${id}-${index}-label`}
              label="名称"
              value={link.label}
              onChange={(label) =>
                onChange(updateAt(links, index, { ...link, label }))
              }
              disabled={disabled}
            />
            <TextInput
              id={`${id}-${index}-href`}
              label="链接"
              value={link.href}
              onChange={(href) =>
                onChange(updateAt(links, index, { ...link, href }))
              }
              disabled={disabled}
              placeholder="/contact 或 https://..."
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 self-end"
              onClick={() => onChange(removeAt(links, index))}
              disabled={disabled || links.length <= minCount}
              aria-label={`删除链接 ${index + 1}`}
              title="删除链接"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function FooterColumnsEditor({
  columns,
  onChange,
  disabled,
}: {
  columns: SiteConfigFooterColumn[];
  onChange: (columns: SiteConfigFooterColumn[]) => void;
  disabled: boolean;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">页脚栏目</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange([
              ...columns,
              { title: '栏目', links: [{ label: '链接', href: '/' }] },
            ])
          }
          disabled={disabled || columns.length >= 4}
        >
          <Plus className="size-4" /> 添加栏目
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {columns.map((column, index) => (
          <div key={index} className="space-y-3 rounded-md border p-3">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <TextInput
                  id={`site-config-footer-column-${index}-title`}
                  label="栏目标题"
                  value={column.title}
                  onChange={(title) =>
                    onChange(updateAt(columns, index, { ...column, title }))
                  }
                  disabled={disabled}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => onChange(removeAt(columns, index))}
                disabled={disabled}
                aria-label={`删除页脚栏目 ${index + 1}`}
                title="删除栏目"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            {column.links.map((link, linkIndex) => (
              <div
                key={linkIndex}
                className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
              >
                <TextInput
                  id={`site-config-footer-column-${index}-link-${linkIndex}-label`}
                  label="名称"
                  value={link.label}
                  onChange={(label) =>
                    onChange(
                      updateAt(columns, index, {
                        ...column,
                        links: updateAt(column.links, linkIndex, {
                          ...link,
                          label,
                        }),
                      })
                    )
                  }
                  disabled={disabled}
                />
                <TextInput
                  id={`site-config-footer-column-${index}-link-${linkIndex}-href`}
                  label="链接"
                  value={link.href}
                  onChange={(href) =>
                    onChange(
                      updateAt(columns, index, {
                        ...column,
                        links: updateAt(column.links, linkIndex, {
                          ...link,
                          href,
                        }),
                      })
                    )
                  }
                  disabled={disabled}
                  placeholder="/contact 或 https://..."
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 self-end"
                  onClick={() =>
                    onChange(
                      updateAt(columns, index, {
                        ...column,
                        links: removeAt(column.links, linkIndex),
                      })
                    )
                  }
                  disabled={disabled || column.links.length <= 1}
                  aria-label={`删除链接 ${linkIndex + 1}`}
                  title="删除链接"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onChange(
                  updateAt(columns, index, {
                    ...column,
                    links: [...column.links, { label: '链接', href: '/' }],
                  })
                )
              }
              disabled={disabled || column.links.length >= 10}
            >
              <Plus className="size-4" /> 添加链接
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function FeaturedCasesEditor({
  content,
  disabled,
  onChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (section: HomeContentDraft['featuredCases']) => void;
}) {
  const section = content.featuredCases;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">精选案例区</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput
            id="home-featured-cases-label"
            label="眉题"
            value={section.label}
            onChange={(label) => onChange({ ...section, label })}
            disabled={disabled}
          />
          <TextInput
            id="home-featured-cases-title"
            label="标题"
            value={section.title}
            onChange={(title) => onChange({ ...section, title })}
            disabled={disabled}
          />
          <TextInput
            id="home-featured-cases-action-label"
            label="查看全部按钮文案"
            value={section.actionLabel}
            onChange={(actionLabel) => onChange({ ...section, actionLabel })}
            disabled={disabled}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function FeedbackItemEditor({
  item,
  index,
  items,
  disabled,
  onChange,
}: {
  item: HomeContentFeedbackItem;
  index: number;
  items: HomeContentFeedbackItem[];
  disabled: boolean;
  onChange: (items: HomeContentFeedbackItem[]) => void;
}) {
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_100px_auto]">
        <TextInput
          id={`home-feedback-${index}-id`}
          label="条目标识"
          value={item.id}
          onChange={(id) => onChange(updateAt(items, index, { ...item, id }))}
          disabled={disabled}
        />
        <TextInput
          id={`home-feedback-${index}-author`}
          label="署名"
          value={item.author}
          onChange={(author) =>
            onChange(updateAt(items, index, { ...item, author }))
          }
          disabled={disabled}
        />
        <TextInput
          id={`home-feedback-${index}-project`}
          label="项目"
          value={item.project}
          onChange={(project) =>
            onChange(updateAt(items, index, { ...item, project }))
          }
          disabled={disabled}
        />
        <NumberInput
          id={`home-feedback-${index}-sort`}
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
          aria-label={`删除评价 ${index + 1}`}
          title="删除评价"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <LongTextInput
        id={`home-feedback-${index}-quote`}
        label="评价内容"
        value={item.quote}
        onChange={(quote) =>
          onChange(updateAt(items, index, { ...item, quote }))
        }
        disabled={disabled}
        rows={3}
      />
    </div>
  );
}

function FeedbackEditor({
  content,
  disabled,
  onChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (feedback: HomeContentDraft['feedback']) => void;
}) {
  const feedback = content.feedback;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">客户评价</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({
              ...feedback,
              items: [
                ...feedback.items,
                {
                  id: nextUniqueId(
                    'feedback',
                    feedback.items.map((item) => item.id)
                  ),
                  quote: '评价内容',
                  author: '合作方（匿名）',
                  project: '合作项目',
                  sortOrder: feedback.items.length,
                },
              ],
            })
          }
          disabled={disabled || feedback.items.length >= 6}
        >
          <Plus className="size-4" /> 添加评价
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="home-feedback-label"
            label="眉题"
            value={feedback.label}
            onChange={(label) => onChange({ ...feedback, label })}
            disabled={disabled}
          />
          <TextInput
            id="home-feedback-title"
            label="标题"
            value={feedback.title}
            onChange={(title) => onChange({ ...feedback, title })}
            disabled={disabled}
          />
          <TextInput
            id="home-feedback-accent"
            label="强调文案"
            value={feedback.accent}
            onChange={(accent) => onChange({ ...feedback, accent })}
            disabled={disabled}
          />
          <TextInput
            id="home-feedback-badge"
            label="首条评价徽标"
            value={feedback.badge}
            onChange={(badge) => onChange({ ...feedback, badge })}
            disabled={disabled}
          />
          <TextInput
            id="home-feedback-highlight"
            label="首条评价高亮词"
            value={feedback.highlight}
            onChange={(highlight) => onChange({ ...feedback, highlight })}
            disabled={disabled}
          />
        </div>
        <LongTextInput
          id="home-feedback-description"
          label="区块说明"
          value={feedback.description}
          onChange={(description) => onChange({ ...feedback, description })}
          disabled={disabled}
        />
        {feedback.items.map((item, index) => (
          <FeedbackItemEditor
            key={index}
            item={item}
            index={index}
            items={feedback.items}
            disabled={disabled}
            onChange={(items) => onChange({ ...feedback, items })}
          />
        ))}
        <p className="text-muted-foreground text-xs">
          第一条评价会作为首页大卡片展示，其余按排序显示在右侧。
        </p>
      </CardContent>
    </Card>
  );
}

function LearningCopyEditor({
  content,
  disabled,
  onChange,
}: {
  content: HomeContentDraft;
  disabled: boolean;
  onChange: (learning: HomeContentDraft['learning']) => void;
}) {
  const learning = content.learning;
  const fields: { key: keyof HomeContentDraft['learning']; label: string }[] = [
    { key: 'title', label: '标题' },
    { key: 'description', label: '说明' },
    { key: 'liveLabel', label: '实时徽标' },
    { key: 'activeLabel', label: '正在学习标签' },
    { key: 'onlineLabel', label: '当前在线标签' },
    { key: 'shareLabel', label: '学习占比标签' },
    { key: 'browsingLabel', label: '在线浏览标签' },
    { key: 'signalTitle', label: '趋势图标题' },
    { key: 'signalDescription', label: '趋势图说明' },
    { key: 'compositionTitle', label: '会话构成标题' },
    { key: 'compositionDescription', label: '会话构成说明' },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">学习动态文案</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map(({ key, label }) => (
            <TextInput
              key={key}
              id={`home-learning-${key}`}
              label={label}
              value={learning[key]}
              onChange={(next) => onChange({ ...learning, [key]: next })}
              disabled={disabled}
            />
          ))}
        </div>
        <p className="text-muted-foreground text-xs">
          在线/学习人数在「站点配置」页维护；此处只管理文案。
        </p>
      </CardContent>
    </Card>
  );
}
