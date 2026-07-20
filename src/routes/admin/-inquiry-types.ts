type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : {};
}

function valueOf(input: UnknownRecord, camel: string, snake: string) {
  return input[camel] ?? input[snake];
}

function stringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function nullableString(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function booleanValue(value: unknown, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

export type InquiryNotificationStatus = 'pending' | 'sent' | 'failed';

export interface AdminInquiryListItem {
  id: string;
  email: string;
  name: string;
  company: string | null;
  service: string;
  budget: string | null;
  messagePreview: string;
  isRead: boolean;
  readAt: string | null;
  notificationStatus: InquiryNotificationStatus;
  createdAt: string;
  deletedAt: string | null;
  purgeAfter: string | null;
}

export interface AdminInquiryDetail extends AdminInquiryListItem {
  message: string;
  notificationErrorCode: string | null;
  updatedAt: string;
}

function notificationStatus(value: unknown): InquiryNotificationStatus {
  return value === 'sent' || value === 'failed' ? value : 'pending';
}

export function normalizeAdminInquiryListItem(
  input: unknown
): AdminInquiryListItem {
  const item = record(input);
  return {
    id: stringValue(item.id),
    email: stringValue(item.email),
    name: stringValue(item.name),
    company: nullableString(item.company),
    service: stringValue(item.service),
    budget: nullableString(item.budget),
    messagePreview: stringValue(
      valueOf(item, 'messagePreview', 'message_preview')
    ),
    isRead: booleanValue(valueOf(item, 'isRead', 'is_read')),
    readAt: nullableString(valueOf(item, 'readAt', 'read_at')),
    notificationStatus: notificationStatus(
      valueOf(item, 'notificationStatus', 'notification_status')
    ),
    createdAt: stringValue(valueOf(item, 'createdAt', 'created_at')),
    deletedAt: nullableString(valueOf(item, 'deletedAt', 'deleted_at')),
    purgeAfter: nullableString(valueOf(item, 'purgeAfter', 'purge_after')),
  };
}

export function normalizeAdminInquiryDetail(
  input: unknown
): AdminInquiryDetail {
  const item = record(input);
  return {
    ...normalizeAdminInquiryListItem(item),
    message: stringValue(item.message),
    notificationErrorCode: nullableString(
      valueOf(item, 'notificationErrorCode', 'notification_error_code')
    ),
    updatedAt: stringValue(valueOf(item, 'updatedAt', 'updated_at')),
  };
}
