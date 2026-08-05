import { Plus, Trash2 } from 'lucide-react';

import { TextField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import {
  CATEGORIES,
  sectionWithDefaults,
  withoutIndex,
  type PortfolioCaseForm,
  type PortfolioCategory,
} from './-cases-shared';
import { MediaAssetField } from './-media-asset-picker';

export function renderPortfolioFields(form: PortfolioCaseForm) {
  return (
    <div className="space-y-4 py-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="category">
          {(field) => (
            <Field>
              <FieldLabel htmlFor={field.name}>类别</FieldLabel>
              <Select
                value={field.state.value || CATEGORIES[0]}
                onValueChange={(value) =>
                  field.handleChange(value as PortfolioCategory)
                }
              >
                <SelectTrigger id={field.name} className="w-full">
                  <SelectValue placeholder="选择类别" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </form.Field>
        <form.Field name="classification">
          {(field) => (
            <TextField
              field={field}
              label="项目分类"
              placeholder="如：企业品牌案例"
            />
          )}
        </form.Field>
      </div>
      <form.Field name="title">
        {(field) => (
          <TextField
            field={field}
            label="案例标题"
            placeholder="输入案例标题"
          />
        )}
      </form.Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="client">
          {(field) => (
            <TextField field={field} label="客户" placeholder="可选" />
          )}
        </form.Field>
        <form.Field name="completedMonth">
          {(field) => (
            <TextField
              field={field}
              label="完成月份"
              type="month"
              placeholder="YYYY-MM"
            />
          )}
        </form.Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="lead">
          {(field) => (
            <TextField field={field} label="负责人" placeholder="可选" />
          )}
        </form.Field>
        <form.Field name="sortOrder">
          {(field) => (
            <TextField
              field={field}
              label="排序"
              type="number"
              placeholder="0"
            />
          )}
        </form.Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="coverImageAssetId">
          {(field) => (
            <MediaAssetField field={field} label="封面图片" kind="image" />
          )}
        </form.Field>
        <form.Field name="videoAssetId">
          {(field) => (
            <MediaAssetField field={field} label="视频素材" kind="video" />
          )}
        </form.Field>
      </div>
      <form.Field name="overview">
        {(field) => (
          <Field>
            <FieldLabel htmlFor={field.name}>案例概述</FieldLabel>
            <Textarea
              id={field.name}
              name={field.name}
              value={field.state.value ?? ''}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
              rows={4}
              placeholder="输入公开案例概述"
            />
          </Field>
        )}
      </form.Field>
      <form.Field name="sections">
        {(field) => {
          const sections = field.state.value;
          return (
            <Field>
              <div className="flex items-center justify-between gap-3">
                <FieldLabel>内容区块</FieldLabel>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (sections.length >= 20) return;
                    field.handleChange([...sections, sectionWithDefaults()]);
                  }}
                  disabled={sections.length >= 20}
                >
                  <Plus className="size-3.5" />
                  添加区块
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">
                内容最多分为 20 个区块；每个区块最多添加 20 条内容。
              </p>
              <div className="space-y-3">
                {sections.length === 0 && (
                  <p className="text-muted-foreground rounded-md border border-dashed p-3 text-sm">
                    暂无内容区块
                  </p>
                )}
                {sections.map((section, sectionIndex) => (
                  <div
                    key={sectionIndex}
                    className="space-y-3 rounded-md border p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium">
                        区块 {sectionIndex + 1}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() =>
                          field.handleChange(
                            withoutIndex(sections, sectionIndex)
                          )
                        }
                        aria-label={`删除区块 ${sectionIndex + 1}`}
                        title={`删除区块 ${sectionIndex + 1}`}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                    <Input
                      value={section.title}
                      onChange={(event) =>
                        field.handleChange(
                          sections.map((current, index) =>
                            index === sectionIndex
                              ? { ...current, title: event.target.value }
                              : current
                          )
                        )
                      }
                      placeholder="区块标题"
                      aria-label={`区块 ${sectionIndex + 1} 标题`}
                    />
                    <Textarea
                      value={section.body}
                      onChange={(event) =>
                        field.handleChange(
                          sections.map((current, index) =>
                            index === sectionIndex
                              ? { ...current, body: event.target.value }
                              : current
                          )
                        )
                      }
                      rows={3}
                      placeholder="区块正文，可选"
                      aria-label={`区块 ${sectionIndex + 1} 正文`}
                    />
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground text-xs">
                          条目
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            if (section.items.length >= 20) return;
                            field.handleChange(
                              sections.map((current, index) =>
                                index === sectionIndex
                                  ? {
                                      ...current,
                                      items: [...current.items, ''],
                                    }
                                  : current
                              )
                            );
                          }}
                          disabled={section.items.length >= 20}
                        >
                          <Plus className="size-3" />
                          添加条目
                        </Button>
                      </div>
                      {section.items.map((item, itemIndex) => (
                        <div
                          key={itemIndex}
                          className="flex items-center gap-2"
                        >
                          <Input
                            value={item}
                            onChange={(event) =>
                              field.handleChange(
                                sections.map((current, index) =>
                                  index === sectionIndex
                                    ? {
                                        ...current,
                                        items: current.items.map(
                                          (entry, entryIndex) =>
                                            entryIndex === itemIndex
                                              ? event.target.value
                                              : entry
                                        ),
                                      }
                                    : current
                                )
                              )
                            }
                            placeholder={`条目 ${itemIndex + 1}`}
                            aria-label={`区块 ${sectionIndex + 1} 条目 ${itemIndex + 1}`}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            onClick={() =>
                              field.handleChange(
                                sections.map((current, index) =>
                                  index === sectionIndex
                                    ? {
                                        ...current,
                                        items: withoutIndex(
                                          current.items,
                                          itemIndex
                                        ),
                                      }
                                    : current
                                )
                              )
                            }
                            aria-label={`删除区块 ${sectionIndex + 1} 条目 ${itemIndex + 1}`}
                            title="删除条目"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Field>
          );
        }}
      </form.Field>
    </div>
  );
}
