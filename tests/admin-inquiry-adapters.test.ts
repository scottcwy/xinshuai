import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeAdminInquiryDetail,
  normalizeAdminInquiryListItem,
} from '../src/routes/admin/-inquiry-types';

test('normalizes inquiry list fields from the frozen camelCase response', () => {
  assert.deepEqual(
    normalizeAdminInquiryListItem({
      id: 'inquiry-1',
      email: 'hello@example.com',
      name: '张三',
      company: '星枢科技',
      service: 'ai-workflow',
      budget: '10-20万',
      messagePreview: '希望了解企业 AI 工作流。',
      isRead: false,
      readAt: null,
      notificationStatus: 'sent',
      createdAt: '2026-07-20T08:00:00.000Z',
      deletedAt: null,
      purgeAfter: null,
    }),
    {
      id: 'inquiry-1',
      email: 'hello@example.com',
      name: '张三',
      company: '星枢科技',
      service: 'ai-workflow',
      budget: '10-20万',
      messagePreview: '希望了解企业 AI 工作流。',
      isRead: false,
      readAt: null,
      notificationStatus: 'sent',
      createdAt: '2026-07-20T08:00:00.000Z',
      deletedAt: null,
      purgeAfter: null,
    }
  );
});

test('normalizes inquiry detail aliases and preserves deletion metadata', () => {
  assert.deepEqual(
    normalizeAdminInquiryDetail({
      id: 'inquiry-2',
      email: 'li@example.com',
      name: '李四',
      company: '',
      service: 'training',
      budget: null,
      message_preview: '摘要',
      message: '这是完整留言。',
      is_read: true,
      read_at: '2026-07-20T09:00:00.000Z',
      notification_status: 'failed',
      notification_error_code: 'EMAIL_UNAVAILABLE',
      created_at: '2026-07-20T08:00:00.000Z',
      updated_at: '2026-07-20T09:30:00.000Z',
      deleted_at: '2026-07-20T10:00:00.000Z',
      purge_after: '2026-08-19T10:00:00.000Z',
    }),
    {
      id: 'inquiry-2',
      email: 'li@example.com',
      name: '李四',
      company: null,
      service: 'training',
      budget: null,
      messagePreview: '摘要',
      message: '这是完整留言。',
      isRead: true,
      readAt: '2026-07-20T09:00:00.000Z',
      notificationStatus: 'failed',
      notificationErrorCode: 'EMAIL_UNAVAILABLE',
      createdAt: '2026-07-20T08:00:00.000Z',
      updatedAt: '2026-07-20T09:30:00.000Z',
      deletedAt: '2026-07-20T10:00:00.000Z',
      purgeAfter: '2026-08-19T10:00:00.000Z',
    }
  );
});

test('inquiry adapters fail closed for malformed optional fields', () => {
  assert.deepEqual(normalizeAdminInquiryListItem(null), {
    id: '',
    email: '',
    name: '',
    company: null,
    service: '',
    budget: null,
    messagePreview: '',
    isRead: false,
    readAt: null,
    notificationStatus: 'pending',
    createdAt: '',
    deletedAt: null,
    purgeAfter: null,
  });

  assert.equal(
    normalizeAdminInquiryDetail({ notificationStatus: 'unexpected' })
      .notificationStatus,
    'pending'
  );
});
