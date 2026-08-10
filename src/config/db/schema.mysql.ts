/**
 * MySQL schema definitions.
 *
 * This is the MySQL dialect of the database schema.
 * To use: set DATABASE_PROVIDER=mysql in .env.local,
 * then copy this file's content into schema.ts.
 */

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  int,
  json,
  longtext,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core';

const table = mysqlTable;

const varchar191 = (name: string) => varchar(name, { length: 191 });

// ─── Auth ────────────────────────────────────────────────────────────────────

export const user = table(
  'user',
  {
    id: varchar191('id').primaryKey(),
    name: varchar191('name').notNull(),
    email: varchar191('email').notNull().unique(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    image: text('image'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    utmSource: varchar('utm_source', { length: 100 }).notNull().default(''),
    ip: varchar('ip', { length: 45 }).notNull().default(''),
    locale: varchar('locale', { length: 20 }).notNull().default(''),
  },
  (table) => [
    index('idx_user_name').on(table.name),
    index('idx_user_created_at').on(table.createdAt),
  ]
);

export const session = table(
  'session',
  {
    id: varchar191('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: varchar191('token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: text('user_agent'),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [
    index('idx_session_user_expires').on(table.userId, table.expiresAt),
  ]
);

export const account = table(
  'account',
  {
    id: varchar191('id').primaryKey(),
    accountId: varchar191('account_id').notNull(),
    providerId: varchar('provider_id', { length: 50 }).notNull(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: varchar('scope', { length: 255 }),
    password: text('password'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index('idx_account_user_id').on(table.userId),
    index('idx_account_provider_account').on(table.providerId, table.accountId),
  ]
);

export const verification = table(
  'verification',
  {
    id: varchar191('id').primaryKey(),
    identifier: varchar191('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [index('idx_verification_identifier').on(table.identifier)]
);

// ─── Content ─────────────────────────────────────────────────────────────────

export const config = table('config', {
  name: varchar191('name').unique().notNull(),
  value: text('value'),
});

export const taxonomy = table(
  'taxonomy',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    parentId: varchar191('parent_id'),
    slug: varchar191('slug').unique().notNull(),
    type: varchar('type', { length: 50 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    image: text('image'),
    icon: varchar191('icon'),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    sort: int('sort').default(0).notNull(),
  },
  (table) => [index('idx_taxonomy_type_status').on(table.type, table.status)]
);

export const post = table(
  'post',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    parentId: varchar191('parent_id'),
    slug: varchar191('slug').unique().notNull(),
    type: varchar('type', { length: 50 }).notNull(),
    title: varchar('title', { length: 255 }),
    description: text('description'),
    image: text('image'),
    content: longtext('content'),
    categories: text('categories'),
    tags: text('tags'),
    authorName: varchar191('author_name'),
    authorImage: text('author_image'),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    sort: int('sort').default(0).notNull(),
  },
  (table) => [index('idx_post_type_status').on(table.type, table.status)]
);

// ─── Business ────────────────────────────────────────────────────────────────

export const order = table(
  'order',
  {
    id: varchar191('id').primaryKey(),
    orderNo: varchar191('order_no').unique().notNull(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: varchar191('user_email'),
    status: varchar('status', { length: 50 }).notNull(),
    amount: int('amount').notNull(),
    currency: varchar('currency', { length: 10 }).notNull(),
    productId: varchar191('product_id'),
    paymentType: varchar('payment_type', { length: 50 }),
    paymentInterval: varchar('payment_interval', { length: 50 }),
    paymentProvider: varchar('payment_provider', { length: 50 }).notNull(),
    paymentSessionId: varchar191('payment_session_id'),
    checkoutInfo: text('checkout_info').notNull(),
    checkoutResult: text('checkout_result'),
    paymentResult: text('payment_result'),
    discountCode: varchar191('discount_code'),
    discountAmount: int('discount_amount'),
    discountCurrency: varchar('discount_currency', { length: 10 }),
    paymentEmail: varchar191('payment_email'),
    paymentAmount: int('payment_amount'),
    paymentCurrency: varchar('payment_currency', { length: 10 }),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    description: text('description'),
    productName: varchar('product_name', { length: 255 }),
    subscriptionId: varchar191('subscription_id'),
    subscriptionResult: text('subscription_result'),
    checkoutUrl: text('checkout_url'),
    callbackUrl: text('callback_url'),
    creditsAmount: int('credits_amount'),
    creditsValidDays: int('credits_valid_days'),
    planName: varchar191('plan_name'),
    paymentProductId: varchar191('payment_product_id'),
    invoiceId: varchar191('invoice_id'),
    invoiceUrl: text('invoice_url'),
    subscriptionNo: varchar191('subscription_no'),
    transactionId: varchar191('transaction_id'),
    paymentUserName: varchar191('payment_user_name'),
    paymentUserId: varchar191('payment_user_id'),
  },
  (table) => [
    index('idx_order_user_status_payment_type').on(
      table.userId,
      table.status,
      table.paymentType
    ),
    index('idx_order_transaction_provider').on(
      table.transactionId,
      table.paymentProvider
    ),
    index('idx_order_created_at').on(table.createdAt),
  ]
);

export const subscription = table(
  'subscription',
  {
    id: varchar191('id').primaryKey(),
    subscriptionNo: varchar191('subscription_no').unique().notNull(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: varchar191('user_email'),
    status: varchar('status', { length: 50 }).notNull(),
    paymentProvider: varchar('payment_provider', { length: 50 }).notNull(),
    subscriptionId: varchar191('subscription_id').notNull(),
    subscriptionResult: text('subscription_result'),
    productId: varchar191('product_id'),
    description: text('description'),
    amount: int('amount'),
    currency: varchar('currency', { length: 10 }),
    interval: varchar('interval', { length: 50 }),
    intervalCount: int('interval_count'),
    trialPeriodDays: int('trial_period_days'),
    currentPeriodStart: timestamp('current_period_start'),
    currentPeriodEnd: timestamp('current_period_end'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    planName: varchar191('plan_name'),
    billingUrl: text('billing_url'),
    productName: varchar('product_name', { length: 255 }),
    creditsAmount: int('credits_amount'),
    creditsValidDays: int('credits_valid_days'),
    paymentProductId: varchar191('payment_product_id'),
    paymentUserId: varchar191('payment_user_id'),
    canceledAt: timestamp('canceled_at'),
    canceledEndAt: timestamp('canceled_end_at'),
    canceledReason: text('canceled_reason'),
    canceledReasonType: varchar('canceled_reason_type', { length: 50 }),
  },
  (table) => [
    index('idx_subscription_user_status_interval').on(
      table.userId,
      table.status,
      table.interval
    ),
    index('idx_subscription_provider_id').on(
      table.subscriptionId,
      table.paymentProvider
    ),
    index('idx_subscription_created_at').on(table.createdAt),
  ]
);

export const credit = table(
  'credit',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: varchar191('user_email'),
    orderNo: varchar191('order_no'),
    subscriptionNo: varchar191('subscription_no'),
    transactionNo: varchar191('transaction_no').unique().notNull(),
    transactionType: varchar('transaction_type', { length: 50 }).notNull(),
    transactionScene: varchar('transaction_scene', { length: 50 }),
    credits: int('credits').notNull(),
    remainingCredits: int('remaining_credits').notNull().default(0),
    description: text('description'),
    expiresAt: timestamp('expires_at'),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    consumedDetail: text('consumed_detail'),
    metadata: text('metadata'),
  },
  (table) => [
    index('idx_credit_consume_fifo').on(
      table.userId,
      table.status,
      table.transactionType,
      table.remainingCredits,
      table.expiresAt
    ),
    index('idx_credit_order_no').on(table.orderNo),
    index('idx_credit_subscription_no').on(table.subscriptionNo),
  ]
);

export const apikey = table(
  'apikey',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    keyHash: varchar191('key_hash').notNull(),
    keyPrefix: varchar191('key_prefix').notNull(),
    title: varchar191('title').notNull(),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_apikey_user_status').on(table.userId, table.status),
    index('idx_apikey_keyhash_status').on(table.keyHash, table.status),
  ]
);

// ─── RBAC ────────────────────────────────────────────────────────────────────

export const role = table(
  'role',
  {
    id: varchar191('id').primaryKey(),
    name: varchar191('name').notNull().unique(),
    title: varchar191('title').notNull(),
    description: text('description'),
    status: varchar('status', { length: 50 }).notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    sort: int('sort').default(0).notNull(),
  },
  (table) => [index('idx_role_status').on(table.status)]
);

export const permission = table(
  'permission',
  {
    id: varchar191('id').primaryKey(),
    code: varchar191('code').notNull().unique(),
    resource: varchar('resource', { length: 50 }).notNull(),
    action: varchar('action', { length: 50 }).notNull(),
    title: varchar191('title').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index('idx_permission_resource_action').on(table.resource, table.action),
  ]
);

export const rolePermission = table(
  'role_permission',
  {
    id: varchar191('id').primaryKey(),
    roleId: varchar191('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    permissionId: varchar191('permission_id')
      .notNull()
      .references(() => permission.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_role_permission_role_permission').on(
      table.roleId,
      table.permissionId
    ),
    uniqueIndex('uq_role_permission_role_permission').on(
      table.roleId,
      table.permissionId
    ),
  ]
);

export const userRole = table(
  'user_role',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    roleId: varchar191('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    expiresAt: timestamp('expires_at'),
  },
  (table) => [
    index('idx_user_role_user_expires').on(table.userId, table.expiresAt),
    uniqueIndex('uq_user_role_user_role').on(table.userId, table.roleId),
  ]
);

export const userTag = table(
  'user_tag',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    tag: varchar191('tag').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index('idx_user_tag_user').on(table.userId),
    uniqueIndex('uq_user_tag_user_tag').on(table.userId, table.tag),
  ]
);

// ─── AI ──────────────────────────────────────────────────────────────────────

export const aiTask = table(
  'ai_task',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    mediaType: varchar('media_type', { length: 50 }).notNull(),
    provider: varchar('provider', { length: 50 }).notNull(),
    model: varchar191('model').notNull(),
    prompt: longtext('prompt').notNull(),
    options: longtext('options'),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    taskId: varchar191('task_id'),
    taskInfo: longtext('task_info'),
    taskResult: longtext('task_result'),
    costCredits: int('cost_credits').notNull().default(0),
    scene: varchar('scene', { length: 100 }).notNull().default(''),
    creditId: varchar191('credit_id'),
  },
  (table) => [
    index('idx_ai_task_user_media_type').on(table.userId, table.mediaType),
    index('idx_ai_task_media_type_status').on(table.mediaType, table.status),
  ]
);

export const chat = table(
  'chat',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    model: varchar191('model').notNull(),
    provider: varchar('provider', { length: 50 }).notNull(),
    title: varchar('title', { length: 255 }).notNull().default(''),
    parts: longtext('parts').notNull(),
    metadata: longtext('metadata'),
    content: longtext('content'),
  },
  (table) => [index('idx_chat_user_status').on(table.userId, table.status)]
);

export const chatMessage = table(
  'chat_message',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    chatId: varchar191('chat_id')
      .notNull()
      .references(() => chat.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 50 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    role: varchar('role', { length: 50 }).notNull(),
    parts: longtext('parts').notNull(),
    metadata: longtext('metadata'),
    model: varchar191('model').notNull(),
    provider: varchar('provider', { length: 50 }).notNull(),
  },
  (table) => [
    index('idx_chat_message_chat_id').on(table.chatId, table.status),
    index('idx_chat_message_user_id').on(table.userId, table.status),
  ]
);

// ─── Learning / course ownership ───────────────────────────────────────────

export const course = table(
  'course',
  {
    id: varchar191('id').primaryKey(),
    title: varchar191('title').notNull(),
    category: varchar191('category').notNull().default(''),
    excerpt: text('excerpt').notNull(),
    contentHtml: longtext('content_html').notNull(),
    coverAssetId: varchar191('cover_asset_id'),
    accessPolicy: varchar('access_policy', { length: 20 })
      .notNull()
      .default('free'),
    accessDays: int('access_days'),
    isPublished: boolean('is_published').default(false).notNull(),
    draftVersion: int('draft_version').default(0).notNull(),
    publishedVersionId: varchar191('published_version_id').references(
      (): AnyMySqlColumn => courseVersion.id
    ),
    publishedAt: timestamp('published_at'),
    sortOrder: int('sort_order').default(0).notNull(),
    createdBy: varchar191('created_by').references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_course_published_sort').on(
      table.isPublished,
      table.sortOrder,
      table.id
    ),
  ]
);

export const courseVersion = table(
  'course_version',
  {
    id: varchar191('id').primaryKey(),
    courseId: varchar191('course_id')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    versionNo: int('version_no').notNull(),
    draftVersion: int('draft_version').notNull(),
    title: text('title').notNull(),
    category: varchar191('category').notNull(),
    excerpt: text('excerpt').notNull(),
    contentHtml: longtext('content_html').notNull(),
    coverAssetId: varchar191('cover_asset_id'),
    accessPolicy: varchar191('access_policy').notNull(),
    accessDays: int('access_days'),
    sortOrder: int('sort_order').notNull(),
    snapshotJson: json('snapshot_json').notNull(),
    createdBy: varchar191('created_by').references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_course_version_no').on(table.courseId, table.versionNo),
    index('idx_course_version_created').on(
      table.courseId,
      table.createdAt,
      table.id
    ),
  ]
);

export const courseTeacher = table(
  'course_teacher',
  {
    id: varchar191('id').primaryKey(),
    courseId: varchar191('course_id')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    teacherUserId: varchar191('teacher_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    assignedBy: varchar191('assigned_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_course_teacher_teacher').on(table.teacherUserId),
    uniqueIndex('uq_course_teacher_course_user').on(
      table.courseId,
      table.teacherUserId
    ),
  ]
);

// ─── Course access history (read dependency for learning/submissions) ──────

export const courseAccessGrant = table(
  'course_access_grant',
  {
    id: varchar191('id').primaryKey(),
    courseId: varchar191('course_id')
      .notNull()
      .references(() => course.id),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    sourceType: varchar191('source_type').notNull(),
    sourceId: varchar191('source_id'),
    startsAt: timestamp('starts_at').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    grantedBy: varchar191('granted_by').references(() => user.id),
    reason: text('reason').notNull(),
    revokedAt: timestamp('revoked_at'),
    revokedBy: varchar191('revoked_by').references(() => user.id),
    revokeReason: text('revoke_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_course_access_grant_active').on(
      table.courseId,
      table.userId,
      table.expiresAt,
      table.id
    ),
    uniqueIndex('uq_course_access_grant_source').on(
      table.sourceType,
      table.sourceId
    ),
  ]
);

export const courseOrder = table(
  'course_order',
  {
    id: varchar191('id').primaryKey(),
    orderNo: varchar191('order_no').notNull().unique(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    courseId: varchar191('course_id')
      .notNull()
      .references(() => course.id),
    amountCents: int('amount_cents').notNull(),
    status: varchar191('status').notNull(),
    paymentMethod: varchar191('payment_method').notNull(),
    externalTradeNo: varchar191('external_trade_no'),
    accessDays: int('access_days').notNull(),
    createdBy: varchar191('created_by')
      .notNull()
      .references(() => user.id),
    confirmedBy: varchar191('confirmed_by').references(() => user.id),
    paidAt: timestamp('paid_at'),
    cancelledAt: timestamp('cancelled_at'),
    refundedBy: varchar191('refunded_by').references(() => user.id),
    refundedAt: timestamp('refunded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index('idx_course_order_status_created').on(
      table.status,
      table.createdAt,
      table.id
    ),
    index('idx_course_order_user_course').on(table.userId, table.courseId),
    uniqueIndex('uq_course_order_external_trade').on(table.externalTradeNo),
  ]
);

export const assignment = table(
  'assignment',
  {
    id: varchar191('id').primaryKey(),
    // Expand-and-contract: nullable until backfill completes; new rows must set it.
    courseId: varchar191('course_id').references(() => course.id),
    name: varchar191('name').notNull(),
    // Legacy mirror columns; the published assignment version is the source of truth.
    contentHtml: longtext('content_html').notNull(),
    contentText: longtext('content_text').notNull(),
    currentVersionId: varchar191('current_version_id').references(
      (): AnyMySqlColumn => assignmentVersion.id
    ),
    publishedVersionId: varchar191('published_version_id').references(
      (): AnyMySqlColumn => assignmentVersion.id
    ),
    availableFrom: timestamp('available_from'),
    dueAt: timestamp('due_at'),
    maxAttempts: int('max_attempts'),
    createdBy: varchar191('created_by').references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_assignment_deleted_created').on(
      table.deletedAt,
      table.createdAt
    ),
    index('idx_assignment_course_created').on(
      table.courseId,
      table.deletedAt,
      table.createdAt,
      table.id
    ),
  ]
);

export const assignmentVersion = table(
  'assignment_version',
  {
    id: varchar191('id').primaryKey(),
    assignmentId: varchar191('assignment_id')
      .notNull()
      .references(() => assignment.id),
    versionNo: int('version_no').notNull(),
    name: varchar191('name').notNull(),
    contentDoc: json('content_doc').notNull(),
    documentSchemaVersion: int('document_schema_version').notNull().default(1),
    changeNote: text('change_note'),
    // Nullable only for backfilled historical versions; services require it.
    createdBy: varchar191('created_by').references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_assignment_version_no').on(
      table.assignmentId,
      table.versionNo
    ),
  ]
);

export const assignmentVersionAttachment = table(
  'assignment_version_attachment',
  {
    id: varchar191('id').primaryKey(),
    assignmentVersionId: varchar191('assignment_version_id')
      .notNull()
      .references(() => assignmentVersion.id),
    assetId: varchar191('asset_id')
      .notNull()
      .references(() => mediaAsset.id),
    type: varchar191('type').notNull(),
    title: varchar191('title'),
    sortOrder: int('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_assignment_version_attachment_asset').on(
      table.assignmentVersionId,
      table.assetId
    ),
    index('idx_assignment_version_attachment_sort').on(
      table.assignmentVersionId,
      table.sortOrder,
      table.id
    ),
    index('idx_assignment_version_attachment_asset').on(table.assetId),
    check(
      'ck_assignment_version_attachment_type',
      sql`${table.type} IN ('image', 'video', 'attachment')`
    ),
  ]
);

export const lessonAssignment = table(
  'lesson_assignment',
  {
    lessonId: varchar191('lesson_id')
      .notNull()
      .references(() => lesson.id),
    assignmentId: varchar191('assignment_id')
      .notNull()
      .references(() => assignment.id),
    sortOrder: int('sort_order').default(0).notNull(),
    // Nullable only for backfilled historical links; services require it.
    createdBy: varchar191('created_by').references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.lessonId, table.assignmentId] }),
    index('idx_lesson_assignment_sort').on(
      table.lessonId,
      table.sortOrder,
      table.assignmentId
    ),
    index('idx_lesson_assignment_assignment').on(table.assignmentId),
  ]
);

export const chapter = table(
  'chapter',
  {
    id: varchar191('id').primaryKey(),
    courseId: varchar191('course_id')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    title: varchar191('title').notNull(),
    sortOrder: int('sort_order').default(0).notNull(),
    unlockDay: int('unlock_day').default(1).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_chapter_course_sort').on(
      table.courseId,
      table.sortOrder,
      table.id
    ),
  ]
);

export const lesson = table(
  'lesson',
  {
    id: varchar191('id').primaryKey(),
    chapterId: varchar191('chapter_id')
      .notNull()
      .references(() => chapter.id, { onDelete: 'cascade' }),
    title: varchar191('title').notNull(),
    description: text('description'),
    videoAssetId: varchar191('video_asset_id'),
    assignmentId: varchar191('assignment_id').references(() => assignment.id),
    isRequired: boolean('is_required').default(true).notNull(),
    sortOrder: int('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_lesson_chapter_sort').on(
      table.chapterId,
      table.sortOrder,
      table.id
    ),
  ]
);

export const lessonProgress = table(
  'lesson_progress',
  {
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    lessonId: varchar191('lesson_id')
      .notNull()
      .references(() => lesson.id),
    completed: boolean('completed').default(false).notNull(),
    completedAt: timestamp('completed_at'),
    lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_lesson_progress_user_lesson').on(
      table.userId,
      table.lessonId
    ),
    index('idx_lesson_progress_user_activity').on(
      table.userId,
      table.lastActivityAt
    ),
  ]
);

export const videoProgress = table(
  'video_progress',
  {
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    lessonId: varchar191('lesson_id')
      .notNull()
      .references(() => lesson.id),
    positionSeconds: int('position_seconds').default(0).notNull(),
    durationSeconds: int('duration_seconds'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_video_progress_user_lesson').on(
      table.userId,
      table.lessonId
    ),
    index('idx_video_progress_user_updated').on(table.userId, table.updatedAt),
  ]
);

// ─── Media, attachments and processing ─────────────────────────────────────

export const mediaAsset = table(
  'media_asset',
  {
    id: varchar191('id').primaryKey(),
    kind: varchar191('kind').notNull(),
    bucketClass: varchar191('bucket_class').notNull(),
    title: varchar191('title').notNull().default(''),
    sourceKey: varchar191('source_key').notNull(),
    manifestKey: varchar191('manifest_key'),
    originalName: varchar191('original_name'),
    mimeType: varchar191('mime_type'),
    sha256: varchar191('sha256'),
    createdBy: varchar191('created_by').references(() => user.id),
    ownerUserId: varchar191('owner_user_id').references(() => user.id),
    pendingExpiresAt: timestamp('pending_expires_at'),
    status: varchar191('status').notNull(),
    errorCode: varchar191('error_code'),
    errorMessage: text('error_message'),
    durationSeconds: int('duration_seconds'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index('idx_media_asset_status_created').on(table.status, table.createdAt),
    index('idx_media_asset_bucket_status').on(table.bucketClass, table.status),
  ]
);

export const mediaUploadRequest = table(
  'media_upload_request',
  {
    id: varchar191('id').primaryKey(),
    actorId: varchar191('actor_id')
      .notNull()
      .references(() => user.id),
    endpointScope: varchar191('endpoint_scope').notNull(),
    idempotencyKey: varchar191('idempotency_key').notNull(),
    preflightHash: varchar191('preflight_hash'),
    requestHash: varchar191('request_hash'),
    kind: varchar191('kind').notNull(),
    status: varchar191('status').notNull(),
    responseStatus: int('response_status'),
    responseJson: longtext('response_json'),
    leaseExpiresAt: timestamp('lease_expires_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_media_upload_request_actor_endpoint_key').on(
      table.actorId,
      table.endpointScope,
      table.idempotencyKey
    ),
    index('idx_media_upload_request_lease').on(
      table.status,
      table.leaseExpiresAt,
      table.createdAt,
      table.id
    ),
    index('idx_media_upload_request_expiry').on(table.expiresAt),
  ]
);

export const mediaUploadSession = table(
  'media_upload_session',
  {
    id: varchar191('id').primaryKey(),
    actorId: varchar191('actor_id')
      .notNull()
      .references(() => user.id),
    kind: varchar191('kind').notNull(),
    assetId: varchar191('asset_id').references(() => mediaAsset.id),
    bucketClass: varchar191('bucket_class').notNull(),
    sourceKey: varchar191('source_key').notNull(),
    originalName: varchar191('original_name').notNull(),
    mimeType: varchar191('mime_type').notNull(),
    declaredSizeBytes: bigint('declared_size_bytes', { mode: 'number' }),
    status: varchar191('status').notNull(),
    uploadId: varchar191('upload_id'),
    scopeType: varchar191('scope_type').notNull(),
    scopeId: varchar191('scope_id').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    confirmedAt: timestamp('confirmed_at'),
    errorCode: varchar191('error_code'),
    errorMessage: varchar191('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('idx_media_upload_session_actor_status_created').on(
      table.actorId,
      table.status,
      table.createdAt,
      table.id
    ),
    index('idx_media_upload_session_asset').on(table.assetId),
    index('idx_media_upload_session_scope').on(table.scopeType, table.scopeId),
    index('idx_media_upload_session_expiry').on(table.expiresAt),
  ]
);

export const workerHeartbeat = table(
  'worker_heartbeat',
  {
    workerName: varchar191('worker_name').primaryKey(),
    workerId: varchar191('worker_id').notNull(),
    lastSeenAt: timestamp('last_seen_at').notNull(),
    metadataJson: longtext('metadata_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [index('idx_worker_heartbeat_last_seen').on(table.lastSeenAt)]
);

export const storageCapacitySnapshot = table(
  'storage_capacity_snapshot',
  {
    id: varchar191('id').primaryKey(),
    publicAssetsBytes: bigint('public_assets_bytes', {
      mode: 'number',
    }).notNull(),
    courseMediaBytes: bigint('course_media_bytes', {
      mode: 'number',
    }).notNull(),
    attachmentsBytes: bigint('attachments_bytes', { mode: 'number' }).notNull(),
    backupsBytes: bigint('backups_bytes', { mode: 'number' }).notNull(),
    totalBytes: bigint('total_bytes', { mode: 'number' }).notNull(),
    collectedAt: timestamp('collected_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_storage_capacity_collected').on(table.collectedAt, table.id),
  ]
);

export const mediaJob = table(
  'media_job',
  {
    id: varchar191('id').primaryKey(),
    assetId: varchar191('asset_id')
      .notNull()
      .references(() => mediaAsset.id),
    kind: varchar191('kind').notNull(),
    status: varchar191('status').notNull(),
    attempts: int('attempts').default(0).notNull(),
    leaseOwner: varchar191('lease_owner'),
    leaseExpiresAt: timestamp('lease_expires_at'),
    // 非最终失败后的下一次自动重试最早时间（指数退避），NULL 表示可立即领取。
    nextAttemptAt: timestamp('next_attempt_at'),
    errorCode: varchar191('error_code'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index('idx_media_job_claim').on(
      table.status,
      table.leaseExpiresAt,
      table.createdAt,
      table.id
    ),
    index('idx_media_job_asset_created').on(table.assetId, table.createdAt),
  ]
);

// ─── Submissions and reviews ───────────────────────────────────────────────

export const submission = table(
  'submission',
  {
    id: varchar191('id').primaryKey(),
    assignmentId: varchar191('assignment_id')
      .notNull()
      .references(() => assignment.id),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    attemptNo: int('attempt_no').notNull(),
    contentHtml: longtext('content_html').notNull(),
    // Expand-and-contract: nullable until backfill completes; new rows must set it.
    // Frozen spec §12: Tiptap JSON submission body is the target source of
    // truth; contentHtml stays as a server-generated compatibility projection.
    contentDoc: json('content_doc'),
    documentSchemaVersion: int('document_schema_version').notNull().default(1),
    assignmentVersionId: varchar191('assignment_version_id').references(
      () => assignmentVersion.id
    ),
    isLate: boolean('is_late').default(false).notNull(),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_submission_assignment_user_attempt').on(
      table.assignmentId,
      table.userId,
      table.attemptNo
    ),
    index('idx_submission_assignment_user_submitted').on(
      table.assignmentId,
      table.userId,
      table.submittedAt,
      table.id
    ),
  ]
);

export const submissionAttachment = table(
  'submission_attachment',
  {
    id: varchar191('id').primaryKey(),
    submissionId: varchar191('submission_id')
      .notNull()
      .references(() => submission.id),
    assetId: varchar191('asset_id')
      .notNull()
      .references(() => mediaAsset.id),
    originalName: varchar191('original_name').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_submission_attachment_submission').on(
      table.submissionId,
      table.createdAt,
      table.id
    ),
    uniqueIndex('uq_submission_attachment_asset').on(
      table.submissionId,
      table.assetId
    ),
    index('idx_submission_attachment_asset').on(table.assetId),
  ]
);

export const submissionReview = table(
  'submission_review',
  {
    id: varchar191('id').primaryKey(),
    submissionId: varchar191('submission_id')
      .notNull()
      .references(() => submission.id),
    reviewerId: varchar191('reviewer_id')
      .notNull()
      .references(() => user.id),
    grade: int('grade').notNull(),
    feedback: text('feedback').notNull(),
    // Rich feedback source of truth; legacy plain-text feedback is mirrored.
    feedbackDoc: json('feedback_doc'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    invalidatedAt: timestamp('invalidated_at'),
    invalidatedBy: varchar191('invalidated_by').references(() => user.id),
    invalidationReason: text('invalidation_reason'),
  },
  (table) => [
    index('idx_submission_review_submission_created').on(
      table.submissionId,
      table.createdAt,
      table.id
    ),
  ]
);

// ─── Site content and audit ────────────────────────────────────────────────

export const siteContentDocument = table(
  'site_content_document',
  {
    id: varchar191('id').primaryKey(),
    key: varchar191('key').notNull().unique(),
    draftJson: longtext('draft_json').notNull(),
    schemaVersion: int('schema_version').notNull().default(1),
    version: int('version').notNull().default(0),
    publishedVersion: int('published_version'),
    updatedBy: varchar191('updated_by').references(() => user.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    publishedAt: timestamp('published_at'),
  },
  (table) => [
    index('idx_site_content_key_version').on(table.key, table.version),
  ]
);

export const siteContentVersion = table(
  'site_content_version',
  {
    id: varchar191('id').primaryKey(),
    documentId: varchar191('document_id')
      .notNull()
      .references(() => siteContentDocument.id, { onDelete: 'cascade' }),
    version: int('version').notNull(),
    contentJson: longtext('content_json').notNull(),
    publishedBy: varchar191('published_by').references(() => user.id),
    publishedAt: timestamp('published_at').defaultNow().notNull(),
    sourceVersionId: varchar191('source_version_id'),
  },
  (table) => [
    uniqueIndex('uq_site_content_version_document_version').on(
      table.documentId,
      table.version
    ),
    index('idx_site_content_version_document_published').on(
      table.documentId,
      table.publishedAt
    ),
  ]
);

// ─── Structured public content and inquiries ───────────────────────────────

export const portfolioCase = table(
  'portfolio_case',
  {
    id: varchar191('id').primaryKey(),
    category: varchar191('category').notNull(),
    classification: varchar191('classification').notNull(),
    title: varchar191('title').notNull(),
    client: varchar191('client').notNull(),
    completedMonth: varchar191('completed_month').notNull(),
    lead: varchar191('lead').notNull(),
    coverImageAssetId: varchar191('cover_image_asset_id').references(
      () => mediaAsset.id
    ),
    videoAssetId: varchar191('video_asset_id').references(() => mediaAsset.id),
    overview: text('overview').notNull(),
    sectionsJson: longtext('sections_json').notNull(),
    sortOrder: int('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_portfolio_case_active_sort').on(
      table.isActive,
      table.sortOrder,
      table.id
    ),
    index('idx_portfolio_case_deleted').on(table.deletedAt),
  ]
);

export const teamMember = table(
  'team_member',
  {
    id: varchar191('id').primaryKey(),
    name: varchar191('name').notNull(),
    role: varchar191('role').notNull(),
    location: varchar191('location').notNull(),
    experience: text('experience').notNull(),
    education: text('education').notNull(),
    honors: text('honors').notNull(),
    bio: text('bio').notNull(),
    experienceItemsJson: longtext('experience_items_json').notNull(),
    portraitImageAssetId: varchar191('portrait_image_asset_id').references(
      () => mediaAsset.id
    ),
    sortOrder: int('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_team_member_active_sort').on(
      table.isActive,
      table.sortOrder,
      table.id
    ),
    index('idx_team_member_deleted').on(table.deletedAt),
  ]
);

export const teamMemberPortfolioCase = table(
  'team_member_portfolio_case',
  {
    id: varchar191('id').primaryKey(),
    memberId: varchar191('member_id')
      .notNull()
      .references(() => teamMember.id, { onDelete: 'cascade' }),
    caseId: varchar191('case_id')
      .notNull()
      .references(() => portfolioCase.id, { onDelete: 'cascade' }),
    sortOrder: int('sort_order').default(0).notNull(),
  },
  (table) => [
    uniqueIndex('uq_team_member_portfolio_case_member_case').on(
      table.memberId,
      table.caseId
    ),
    index('idx_team_member_portfolio_case_member_sort').on(
      table.memberId,
      table.sortOrder,
      table.caseId
    ),
  ]
);

export const brand = table(
  'brand',
  {
    id: varchar191('id').primaryKey(),
    name: varchar191('name').notNull(),
    logoImageAssetId: varchar191('logo_image_asset_id').references(
      () => mediaAsset.id
    ),
    websiteUrl: text('website_url'),
    sortOrder: int('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_brand_active_sort').on(
      table.isActive,
      table.sortOrder,
      table.id
    ),
    index('idx_brand_deleted').on(table.deletedAt),
  ]
);

export const socialAccount = table(
  'social_account',
  {
    id: varchar191('id').primaryKey(),
    name: varchar191('name').notNull(),
    logoImageAssetId: varchar191('logo_image_asset_id').references(
      () => mediaAsset.id
    ),
    url: text('url'),
    sortOrder: int('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_social_account_active_sort').on(
      table.isActive,
      table.sortOrder,
      table.id
    ),
    index('idx_social_account_deleted').on(table.deletedAt),
  ]
);

export const inquiry = table(
  'inquiry',
  {
    id: varchar191('id').primaryKey(),
    email: varchar191('email').notNull(),
    name: varchar191('name').notNull(),
    company: varchar191('company').notNull().default(''),
    service: varchar191('service').notNull(),
    budget: varchar191('budget').notNull().default(''),
    message: text('message').notNull(),
    dedupeKey: varchar191('dedupe_key').notNull(),
    ipHash: varchar191('ip_hash').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    readAt: timestamp('read_at'),
    notificationStatus: varchar191('notification_status')
      .default('pending')
      .notNull(),
    notificationErrorCode: varchar191('notification_error_code'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
    deletedAt: timestamp('deleted_at'),
    purgeAfter: timestamp('purge_after'),
  },
  (table) => [
    index('idx_inquiry_created').on(table.createdAt, table.id),
    index('idx_inquiry_filter').on(
      table.isRead,
      table.service,
      table.deletedAt,
      table.createdAt
    ),
    index('idx_inquiry_dedupe_created').on(table.dedupeKey, table.createdAt),
  ]
);

export const inquiryAttempt = table(
  'inquiry_attempt',
  {
    id: varchar191('id').primaryKey(),
    ipHash: varchar191('ip_hash').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_inquiry_attempt_ip_created').on(table.ipHash, table.createdAt),
    index('idx_inquiry_attempt_created').on(table.createdAt),
  ]
);

export const rateLimitEvent = table(
  'rate_limit_event',
  {
    id: varchar191('id').primaryKey(),
    key: varchar191('key').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_rate_limit_event_key_created').on(table.key, table.createdAt),
  ]
);

export const auditLog = table(
  'audit_log',
  {
    id: varchar191('id').primaryKey(),
    actorId: varchar191('actor_id').references(() => user.id),
    action: varchar191('action').notNull(),
    resourceType: varchar191('resource_type').notNull(),
    resourceId: varchar191('resource_id').notNull(),
    beforeJson: longtext('before_json'),
    afterJson: longtext('after_json'),
    ip: varchar('ip', { length: 45 }),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_log_resource_created').on(
      table.resourceType,
      table.resourceId,
      table.createdAt
    ),
    index('idx_audit_log_actor_created').on(table.actorId, table.createdAt),
  ]
);

export const systemAlert = table(
  'system_alert',
  {
    id: varchar191('id').primaryKey(),
    type: varchar191('type').notNull(),
    severity: varchar191('severity').notNull(),
    status: varchar191('status').default('open').notNull(),
    message: text('message').notNull(),
    detectedAt: timestamp('detected_at').defaultNow().notNull(),
    resolvedBy: varchar191('resolved_by').references(() => user.id),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [
    index('idx_system_alert_status_detected').on(
      table.status,
      table.detectedAt
    ),
    index('idx_system_alert_type_detected').on(table.type, table.detectedAt),
  ]
);

// ─── Types ───────────────────────────────────────────────────────────────────

export type User = typeof user.$inferSelect;
export type NewUser = typeof user.$inferInsert;
export type Session = typeof session.$inferSelect;
export type NewSession = typeof session.$inferInsert;
export type Account = typeof account.$inferSelect;
export type NewAccount = typeof account.$inferInsert;
export type Verification = typeof verification.$inferSelect;
export type Config = typeof config.$inferSelect;
export type Taxonomy = typeof taxonomy.$inferSelect;
export type NewTaxonomy = typeof taxonomy.$inferInsert;
export type Post = typeof post.$inferSelect;
export type NewPost = typeof post.$inferInsert;
export type Order = typeof order.$inferSelect;
export type NewOrder = typeof order.$inferInsert;
export type Subscription = typeof subscription.$inferSelect;
export type NewSubscription = typeof subscription.$inferInsert;
export type Credit = typeof credit.$inferSelect;
export type NewCredit = typeof credit.$inferInsert;
export type Apikey = typeof apikey.$inferSelect;
export type NewApikey = typeof apikey.$inferInsert;
export type Role = typeof role.$inferSelect;
export type NewRole = typeof role.$inferInsert;
export type Permission = typeof permission.$inferSelect;
export type RolePermission = typeof rolePermission.$inferSelect;
export type SystemAlert = typeof systemAlert.$inferSelect;
export type NewSystemAlert = typeof systemAlert.$inferInsert;
export type UserRole = typeof userRole.$inferSelect;
export type UserTag = typeof userTag.$inferSelect;
export type NewUserTag = typeof userTag.$inferInsert;
export type AiTask = typeof aiTask.$inferSelect;
export type NewAiTask = typeof aiTask.$inferInsert;
export type Chat = typeof chat.$inferSelect;
export type NewChat = typeof chat.$inferInsert;
export type ChatMessage = typeof chatMessage.$inferSelect;
export type NewChatMessage = typeof chatMessage.$inferInsert;
export type Course = typeof course.$inferSelect;
export type NewCourse = typeof course.$inferInsert;
export type CourseVersion = typeof courseVersion.$inferSelect;
export type NewCourseVersion = typeof courseVersion.$inferInsert;
export type CourseTeacher = typeof courseTeacher.$inferSelect;
export type NewCourseTeacher = typeof courseTeacher.$inferInsert;
export type CourseAccessGrant = typeof courseAccessGrant.$inferSelect;
export type NewCourseAccessGrant = typeof courseAccessGrant.$inferInsert;
export type CourseOrder = typeof courseOrder.$inferSelect;
export type NewCourseOrder = typeof courseOrder.$inferInsert;
export type Assignment = typeof assignment.$inferSelect;
export type NewAssignment = typeof assignment.$inferInsert;
export type AssignmentVersion = typeof assignmentVersion.$inferSelect;
export type NewAssignmentVersion = typeof assignmentVersion.$inferInsert;
export type AssignmentVersionAttachment =
  typeof assignmentVersionAttachment.$inferSelect;
export type NewAssignmentVersionAttachment =
  typeof assignmentVersionAttachment.$inferInsert;
export type LessonAssignment = typeof lessonAssignment.$inferSelect;
export type NewLessonAssignment = typeof lessonAssignment.$inferInsert;
export type Chapter = typeof chapter.$inferSelect;
export type NewChapter = typeof chapter.$inferInsert;
export type Lesson = typeof lesson.$inferSelect;
export type NewLesson = typeof lesson.$inferInsert;
export type LessonProgress = typeof lessonProgress.$inferSelect;
export type NewLessonProgress = typeof lessonProgress.$inferInsert;
export type VideoProgress = typeof videoProgress.$inferSelect;
export type NewVideoProgress = typeof videoProgress.$inferInsert;
export type MediaAsset = typeof mediaAsset.$inferSelect;
export type NewMediaAsset = typeof mediaAsset.$inferInsert;
export type MediaJob = typeof mediaJob.$inferSelect;
export type NewMediaJob = typeof mediaJob.$inferInsert;
export type MediaUploadRequest = typeof mediaUploadRequest.$inferSelect;
export type NewMediaUploadRequest = typeof mediaUploadRequest.$inferInsert;
export type MediaUploadSession = typeof mediaUploadSession.$inferSelect;
export type NewMediaUploadSession = typeof mediaUploadSession.$inferInsert;
export type WorkerHeartbeat = typeof workerHeartbeat.$inferSelect;
export type NewWorkerHeartbeat = typeof workerHeartbeat.$inferInsert;
export type StorageCapacitySnapshot =
  typeof storageCapacitySnapshot.$inferSelect;
export type NewStorageCapacitySnapshot =
  typeof storageCapacitySnapshot.$inferInsert;
export type Submission = typeof submission.$inferSelect;
export type NewSubmission = typeof submission.$inferInsert;
export type SubmissionAttachment = typeof submissionAttachment.$inferSelect;
export type NewSubmissionAttachment = typeof submissionAttachment.$inferInsert;
export type SubmissionReview = typeof submissionReview.$inferSelect;
export type NewSubmissionReview = typeof submissionReview.$inferInsert;
export type SiteContentDocument = typeof siteContentDocument.$inferSelect;
export type NewSiteContentDocument = typeof siteContentDocument.$inferInsert;
export type SiteContentVersion = typeof siteContentVersion.$inferSelect;
export type NewSiteContentVersion = typeof siteContentVersion.$inferInsert;
export type PortfolioCase = typeof portfolioCase.$inferSelect;
export type NewPortfolioCase = typeof portfolioCase.$inferInsert;
export type TeamMember = typeof teamMember.$inferSelect;
export type NewTeamMember = typeof teamMember.$inferInsert;
export type TeamMemberPortfolioCase =
  typeof teamMemberPortfolioCase.$inferSelect;
export type NewTeamMemberPortfolioCase =
  typeof teamMemberPortfolioCase.$inferInsert;
export type Brand = typeof brand.$inferSelect;
export type NewBrand = typeof brand.$inferInsert;
export type SocialAccount = typeof socialAccount.$inferSelect;
export type NewSocialAccount = typeof socialAccount.$inferInsert;
export type Inquiry = typeof inquiry.$inferSelect;
export type NewInquiry = typeof inquiry.$inferInsert;
export type InquiryAttempt = typeof inquiryAttempt.$inferSelect;
export type NewInquiryAttempt = typeof inquiryAttempt.$inferInsert;
export type AuditLog = typeof auditLog.$inferSelect;
export type NewAuditLog = typeof auditLog.$inferInsert;

// ─── Tickets (support) ───────────────────────────────────────────────────────

export const ticket = table(
  'ticket',
  {
    id: varchar191('id').primaryKey(),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    title: varchar('title', { length: 255 }).notNull(),
    status: varchar('status', { length: 50 }).notNull().default('open'), // open | replied | closed
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().onUpdateNow().notNull(),
  },
  (t) => [
    index('idx_ticket_user').on(t.userId),
    index('idx_ticket_status').on(t.status),
  ]
);

export const ticketMessage = table(
  'ticket_message',
  {
    id: varchar191('id').primaryKey(),
    ticketId: varchar191('ticket_id')
      .notNull()
      .references(() => ticket.id),
    userId: varchar191('user_id')
      .notNull()
      .references(() => user.id),
    role: varchar('role', { length: 50 }).notNull().default('user'), // user | admin
    content: longtext('content').notNull(),
    attachments: longtext('attachments').notNull(), // JSON array of image URLs (default [] set by service)
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_ticket_message_ticket').on(t.ticketId)]
);

export type Ticket = typeof ticket.$inferSelect;
export type NewTicket = typeof ticket.$inferInsert;
export type TicketMessage = typeof ticketMessage.$inferSelect;
export type NewTicketMessage = typeof ticketMessage.$inferInsert;

// ─── Custom tables ───────────────────────────────────────────────────────────
// Add your own tables below this line.
