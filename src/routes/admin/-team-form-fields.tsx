import type { UseQueryResult } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';

import type { PageResult } from '@/lib/api-client';
import { AdminErrorState } from '@/components/admin/admin-state';
import { TextField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

import { MediaAssetField } from './-media-asset-picker';
import type { AdminPortfolioCase } from './-portfolio-types';
import { withoutIndex, type TeamMemberForm } from './-team-shared';

export function renderTeamFields(
  form: TeamMemberForm,
  portfolioOptionsQuery: UseQueryResult<
    Pick<PageResult<AdminPortfolioCase>, 'items' | 'total'>
  >
) {
  const portfolioOptions = portfolioOptionsQuery.data?.items ?? [];
  return (
    <div className="space-y-4 py-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="name">
          {(field) => (
            <TextField field={field} label="姓名" placeholder="输入成员姓名" />
          )}
        </form.Field>
        <form.Field name="role">
          {(field) => (
            <TextField field={field} label="职位" placeholder="输入公开职位" />
          )}
        </form.Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="location">
          {(field) => (
            <TextField field={field} label="地点" placeholder="可选" />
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
        <form.Field name="experience">
          {(field) => (
            <Field>
              <FieldLabel htmlFor={field.name}>经历</FieldLabel>
              <Textarea
                id={field.name}
                name={field.name}
                value={field.state.value ?? ''}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                rows={4}
                placeholder="输入主要经历"
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="education">
          {(field) => (
            <Field>
              <FieldLabel htmlFor={field.name}>教育背景</FieldLabel>
              <Textarea
                id={field.name}
                name={field.name}
                value={field.state.value ?? ''}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                rows={4}
                placeholder="可选"
              />
            </Field>
          )}
        </form.Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="honors">
          {(field) => (
            <Field>
              <FieldLabel htmlFor={field.name}>荣誉</FieldLabel>
              <Textarea
                id={field.name}
                name={field.name}
                value={field.state.value ?? ''}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                rows={4}
                placeholder="可选"
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="bio">
          {(field) => (
            <Field>
              <FieldLabel htmlFor={field.name}>个人简介</FieldLabel>
              <Textarea
                id={field.name}
                name={field.name}
                value={field.state.value ?? ''}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
                rows={4}
                placeholder="可选"
              />
            </Field>
          )}
        </form.Field>
      </div>
      <form.Field name="portraitImageAssetId">
        {(field) => (
          <MediaAssetField field={field} label="头像图片" kind="image" />
        )}
      </form.Field>
      <form.Field name="experienceItems">
        {(field) => {
          const items = field.state.value;
          return (
            <Field>
              <div className="flex items-center justify-between gap-3">
                <FieldLabel>经历条目</FieldLabel>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (items.length >= 20) return;
                    field.handleChange([...items, '']);
                  }}
                  disabled={items.length >= 20}
                >
                  <Plus className="size-3.5" />
                  添加条目
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">
                最多 20 条，每条为纯文本。
              </p>
              <div className="space-y-2">
                {items.length === 0 && (
                  <p className="text-muted-foreground rounded-md border border-dashed p-3 text-sm">
                    暂无经历条目
                  </p>
                )}
                {items.map((item, itemIndex) => (
                  <div key={itemIndex} className="flex items-center gap-2">
                    <Input
                      value={item}
                      onChange={(event) =>
                        field.handleChange(
                          items.map((current, index) =>
                            index === itemIndex ? event.target.value : current
                          )
                        )
                      }
                      placeholder={`经历条目 ${itemIndex + 1}`}
                      aria-label={`经历条目 ${itemIndex + 1}`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      onClick={() =>
                        field.handleChange(withoutIndex(items, itemIndex))
                      }
                      aria-label={`删除经历条目 ${itemIndex + 1}`}
                      title="删除经历条目"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                ))}
              </div>
            </Field>
          );
        }}
      </form.Field>
      <form.Field name="portfolioCaseIds">
        {(field) => {
          const selectedIds = field.state.value;
          return (
            <Field>
              <FieldLabel>关联案例</FieldLabel>
              <p className="text-muted-foreground text-xs">
                只能选择未删除案例，最多 20 个；保存时会按选择顺序写入。
              </p>
              {portfolioOptionsQuery.isError && (
                <AdminErrorState
                  error={portfolioOptionsQuery.error}
                  onRetry={() => portfolioOptionsQuery.refetch()}
                  retrying={portfolioOptionsQuery.isFetching}
                  compact
                />
              )}
              {portfolioOptionsQuery.isPending && (
                <div className="space-y-2" role="status" aria-busy="true">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                  <span className="sr-only">正在加载案例候选</span>
                </div>
              )}
              {!portfolioOptionsQuery.isPending &&
                !portfolioOptionsQuery.isError && (
                  <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                    {portfolioOptions.length === 0 ? (
                      <p className="text-muted-foreground text-sm">
                        暂无可关联案例
                      </p>
                    ) : (
                      portfolioOptions.map((portfolioCase) => (
                        <label
                          key={portfolioCase.id}
                          className="hover:bg-muted flex min-w-0 items-start gap-3 rounded-md p-2"
                        >
                          <Checkbox
                            checked={selectedIds.includes(portfolioCase.id)}
                            disabled={
                              !selectedIds.includes(portfolioCase.id) &&
                              selectedIds.length >= 20
                            }
                            onCheckedChange={(checked) => {
                              if (checked === true) {
                                field.handleChange(
                                  selectedIds.includes(portfolioCase.id)
                                    ? selectedIds
                                    : [...selectedIds, portfolioCase.id]
                                );
                              } else {
                                const selectedIndex = selectedIds.indexOf(
                                  portfolioCase.id
                                );
                                if (selectedIndex >= 0) {
                                  field.handleChange(
                                    withoutIndex(selectedIds, selectedIndex)
                                  );
                                }
                              }
                            }}
                            aria-label={`关联案例 ${portfolioCase.title}`}
                          />
                          <span className="min-w-0 text-sm break-words">
                            {portfolioCase.title}
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                )}
            </Field>
          );
        }}
      </form.Field>
    </div>
  );
}
