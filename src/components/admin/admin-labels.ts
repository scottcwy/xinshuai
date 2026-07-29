import { m } from '@/paraglide/messages.js';

export const adminTableLabels = {
  searchPlaceholder: m['admin.table.search_placeholder'](),
  columns: m['admin.table.columns'](),
  columnVisibility: m['admin.table.column_visibility'](),
  refresh: m['admin.table.refresh'](),
  retry: m['admin.table.retry'](),
  reload: m['admin.table.reload'](),
  total: (count: number) => m['admin.table.total']({ count }),
  previous: m['admin.table.previous'](),
  next: m['admin.table.next'](),
  noData: m['admin.table.no_data'](),
  forbidden: m['admin.table.forbidden'](),
  conflict: m['admin.table.conflict'](),
  unauthorized: m['admin.table.unauthorized'](),
  error: m['admin.table.error'](),
  unauthorizedDescription: m['admin.table.unauthorized_description'](),
  requestFailed: m['admin.table.request_failed'](),
  errorMessage: (error: unknown) => adminErrorMessage(error),
};

export const adminUploadLabels = {
  dropToUpload: m['admin.upload.drop_to_upload'](),
  preview: m['admin.upload.preview'](),
  replace: m['admin.upload.replace'](),
  uploading: m['admin.upload.uploading'](),
  failed: m['admin.upload.failed'](),
  remove: m['admin.upload.remove'](),
  upload: m['admin.upload.upload'](),
  maxSize: (size: number) => m['admin.upload.max_size']({ size }),
  uploadFailed: m['admin.upload.upload_failed'](),
  onlyImage: m['admin.upload.only_image'](),
  exceedsLimit: (name: string, size: number) =>
    m['admin.upload.exceeds_limit']({ name, size }),
  notImage: (name: string) => m['admin.upload.not_image']({ name }),
  onlyFirst: (count: number) => m['admin.upload.only_first']({ count }),
  errorMessage: (error: unknown) =>
    adminErrorMessage(error, '请求未能完成，请稍后重试。'),
};

export const adminEditorLabels = {
  bold: m['admin.editor.bold'](),
  italic: m['admin.editor.italic'](),
  strikethrough: m['admin.editor.strikethrough'](),
  inlineCode: m['admin.editor.inline_code'](),
  heading2: m['admin.editor.heading_2'](),
  heading3: m['admin.editor.heading_3'](),
  bulletList: m['admin.editor.bullet_list'](),
  orderedList: m['admin.editor.ordered_list'](),
  blockquote: m['admin.editor.blockquote'](),
  codeBlock: m['admin.editor.code_block'](),
  link: m['admin.editor.link'](),
  removeLink: m['admin.editor.remove_link'](),
  insertImage: m['admin.editor.insert_image'](),
  horizontalRule: m['admin.editor.horizontal_rule'](),
  undo: m['admin.editor.undo'](),
  redo: m['admin.editor.redo'](),
  urlPrompt: m['admin.editor.url_prompt'](),
  uploadFailed: adminUploadLabels.uploadFailed,
};

export const adminUserMenuLabels = {
  profile: m['admin.user_menu.profile'](),
  language: m['admin.user_menu.language'](),
  theme: m['admin.user_menu.theme'](),
  light: m['admin.user_menu.light'](),
  dark: m['admin.user_menu.dark'](),
  system: m['admin.user_menu.system'](),
  signOut: m['admin.user_menu.sign_out'](),
  localeName: (locale: string) =>
    locale === 'zh'
      ? m['admin.user_menu.locale_zh']()
      : m['admin.user_menu.locale_en'](),
};

export function adminErrorMessage(
  error: unknown,
  fallback: string = m['admin.table.request_failed']()
) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const normalized = message.trim().toLowerCase();

  if (
    !normalized ||
    normalized === 'failed to fetch' ||
    normalized === 'load failed' ||
    normalized === 'network error' ||
    normalized === 'network request failed' ||
    normalized === 'networkerror when attempting to fetch resource.' ||
    normalized === 'request failed' ||
    /^request failed \(\d+\)$/.test(normalized) ||
    normalized === 'internal error'
  ) {
    return fallback;
  }

  if (normalized === 'unauthorized') return m['admin.table.unauthorized']();
  if (normalized === 'forbidden') return m['admin.table.forbidden']();
  return message;
}

export function adminStatusLabel(status: string) {
  const labels: Record<string, string> = {
    active: '启用',
    archived: '已归档',
    canceled: '已取消',
    consume: '消费',
    created: '已创建',
    deleted: '已删除',
    draft: '草稿',
    expired: '已过期',
    failed: '失败',
    grant: '授予',
    gift: '赠送',
    inactive: '停用',
    month: '月付',
    one_time: '一次性',
    'one-time': '一次性',
    paid: '已支付',
    paused: '已暂停',
    pending: '待处理',
    pending_cancel: '待取消',
    processing: '处理中',
    payment: '支付',
    published: '已发布',
    renewal: '续费',
    renew: '续费',
    reward: '奖励',
    subscription: '订阅',
    trialing: '试用中',
    week: '周付',
    year: '年付',
  };
  return labels[status] || status;
}
