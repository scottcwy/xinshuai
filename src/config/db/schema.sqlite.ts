/**
 * SQLite schema definitions.
 *
 * This is the SQLite dialect of the database schema.
 * To use: set DATABASE_PROVIDER=sqlite in .env.local
 */

import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

const table = sqliteTable;

const sqliteNowMs = sql`(cast((julianday('now') - 2440587.5)*86400000 as integer))`;

// ─── Auth ────────────────────────────────────────────────────────────────────

export const user = table(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('email_verified', { mode: 'boolean' })
      .default(false)
      .notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).default(true).notNull(),
    image: text('image'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    utmSource: text('utm_source').notNull().default(''),
    ip: text('ip').notNull().default(''),
    locale: text('locale').notNull().default(''),
  },
  (table) => [
    index('idx_user_name').on(table.name),
    index('idx_user_created_at').on(table.createdAt),
  ]
);

export const session = table(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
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
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('idx_account_user_id').on(table.userId),
    index('idx_account_provider_account').on(table.providerId, table.accountId),
  ]
);

export const verification = table(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('idx_verification_identifier').on(table.identifier)]
);

// ─── Content ─────────────────────────────────────────────────────────────────

export const config = table('config', {
  name: text('name').unique().notNull(),
  value: text('value'),
});

export const taxonomy = table(
  'taxonomy',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    slug: text('slug').unique().notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    image: text('image'),
    icon: text('icon'),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    sort: integer('sort').default(0).notNull(),
  },
  (table) => [index('idx_taxonomy_type_status').on(table.type, table.status)]
);

export const post = table(
  'post',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    slug: text('slug').unique().notNull(),
    type: text('type').notNull(),
    title: text('title'),
    description: text('description'),
    image: text('image'),
    content: text('content'),
    categories: text('categories'),
    tags: text('tags'),
    authorName: text('author_name'),
    authorImage: text('author_image'),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    sort: integer('sort').default(0).notNull(),
  },
  (table) => [index('idx_post_type_status').on(table.type, table.status)]
);

// ─── Business ────────────────────────────────────────────────────────────────

export const order = table(
  'order',
  {
    id: text('id').primaryKey(),
    orderNo: text('order_no').unique().notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: text('user_email'),
    status: text('status').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    productId: text('product_id'),
    paymentType: text('payment_type'),
    paymentInterval: text('payment_interval'),
    paymentProvider: text('payment_provider').notNull(),
    paymentSessionId: text('payment_session_id'),
    checkoutInfo: text('checkout_info').notNull(),
    checkoutResult: text('checkout_result'),
    paymentResult: text('payment_result'),
    discountCode: text('discount_code'),
    discountAmount: integer('discount_amount'),
    discountCurrency: text('discount_currency'),
    paymentEmail: text('payment_email'),
    paymentAmount: integer('payment_amount'),
    paymentCurrency: text('payment_currency'),
    paidAt: integer('paid_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    description: text('description'),
    productName: text('product_name'),
    subscriptionId: text('subscription_id'),
    subscriptionResult: text('subscription_result'),
    checkoutUrl: text('checkout_url'),
    callbackUrl: text('callback_url'),
    creditsAmount: integer('credits_amount'),
    creditsValidDays: integer('credits_valid_days'),
    planName: text('plan_name'),
    paymentProductId: text('payment_product_id'),
    invoiceId: text('invoice_id'),
    invoiceUrl: text('invoice_url'),
    subscriptionNo: text('subscription_no'),
    transactionId: text('transaction_id'),
    paymentUserName: text('payment_user_name'),
    paymentUserId: text('payment_user_id'),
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
    id: text('id').primaryKey(),
    subscriptionNo: text('subscription_no').unique().notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: text('user_email'),
    status: text('status').notNull(),
    paymentProvider: text('payment_provider').notNull(),
    subscriptionId: text('subscription_id').notNull(),
    subscriptionResult: text('subscription_result'),
    productId: text('product_id'),
    description: text('description'),
    amount: integer('amount'),
    currency: text('currency'),
    interval: text('interval'),
    intervalCount: integer('interval_count'),
    trialPeriodDays: integer('trial_period_days'),
    currentPeriodStart: integer('current_period_start', {
      mode: 'timestamp_ms',
    }),
    currentPeriodEnd: integer('current_period_end', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    planName: text('plan_name'),
    billingUrl: text('billing_url'),
    productName: text('product_name'),
    creditsAmount: integer('credits_amount'),
    creditsValidDays: integer('credits_valid_days'),
    paymentProductId: text('payment_product_id'),
    paymentUserId: text('payment_user_id'),
    canceledAt: integer('canceled_at', { mode: 'timestamp_ms' }),
    canceledEndAt: integer('canceled_end_at', { mode: 'timestamp_ms' }),
    canceledReason: text('canceled_reason'),
    canceledReasonType: text('canceled_reason_type'),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userEmail: text('user_email'),
    orderNo: text('order_no'),
    subscriptionNo: text('subscription_no'),
    transactionNo: text('transaction_no').unique().notNull(),
    transactionType: text('transaction_type').notNull(),
    transactionScene: text('transaction_scene'),
    credits: integer('credits').notNull(),
    remainingCredits: integer('remaining_credits').notNull().default(0),
    description: text('description'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    keyHash: text('key_hash').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    title: text('title').notNull(),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    name: text('name').notNull().unique(),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').notNull(),
    isSystem: integer('is_system', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    sort: integer('sort').default(0).notNull(),
  },
  (table) => [index('idx_role_status').on(table.status)]
);

export const permission = table(
  'permission',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    resource: text('resource').notNull(),
    action: text('action').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('idx_permission_resource_action').on(table.resource, table.action),
  ]
);

export const rolePermission = table(
  'role_permission',
  {
    id: text('id').primaryKey(),
    roleId: text('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    permissionId: text('permission_id')
      .notNull()
      .references(() => permission.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    roleId: text('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('idx_user_role_user_expires').on(table.userId, table.expiresAt),
    uniqueIndex('uq_user_role_user_role').on(table.userId, table.roleId),
  ]
);

export const userTag = table(
  'user_tag',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    mediaType: text('media_type').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    prompt: text('prompt').notNull(),
    options: text('options'),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    taskId: text('task_id'),
    taskInfo: text('task_info'),
    taskResult: text('task_result'),
    costCredits: integer('cost_credits').notNull().default(0),
    scene: text('scene').notNull().default(''),
    creditId: text('credit_id'),
  },
  (table) => [
    index('idx_ai_task_user_media_type').on(table.userId, table.mediaType),
    index('idx_ai_task_media_type_status').on(table.mediaType, table.status),
  ]
);

export const chat = table(
  'chat',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    model: text('model').notNull(),
    provider: text('provider').notNull(),
    title: text('title').notNull().default(''),
    parts: text('parts').notNull(),
    metadata: text('metadata'),
    content: text('content'),
  },
  (table) => [index('idx_chat_user_status').on(table.userId, table.status)]
);

export const chatMessage = table(
  'chat_message',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    chatId: text('chat_id')
      .notNull()
      .references(() => chat.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    role: text('role').notNull(),
    parts: text('parts').notNull(),
    metadata: text('metadata'),
    model: text('model').notNull(),
    provider: text('provider').notNull(),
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
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    category: text('category').notNull().default(''),
    excerpt: text('excerpt').notNull().default(''),
    contentHtml: text('content_html').notNull().default(''),
    coverAssetId: text('cover_asset_id'),
    accessPolicy: text('access_policy').notNull().default('free'),
    accessDays: integer('access_days'),
    isPublished: integer('is_published', { mode: 'boolean' })
      .default(false)
      .notNull(),
    draftVersion: integer('draft_version').default(0).notNull(),
    publishedVersionId: text('published_version_id').references(
      (): AnySQLiteColumn => courseVersion.id
    ),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdBy: text('created_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    versionNo: integer('version_no').notNull(),
    draftVersion: integer('draft_version').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    excerpt: text('excerpt').notNull(),
    contentHtml: text('content_html').notNull(),
    coverAssetId: text('cover_asset_id'),
    accessPolicy: text('access_policy').notNull(),
    accessDays: integer('access_days'),
    sortOrder: integer('sort_order').notNull(),
    snapshotJson: text('snapshot_json', { mode: 'json' }).notNull(),
    createdBy: text('created_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    teacherUserId: text('teacher_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    assignedBy: text('assigned_by')
      .notNull()
      .references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => course.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id'),
    startsAt: integer('starts_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    grantedBy: text('granted_by').references(() => user.id),
    reason: text('reason').notNull(),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    revokedBy: text('revoked_by').references(() => user.id),
    revokeReason: text('revoke_reason'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    orderNo: text('order_no').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    courseId: text('course_id')
      .notNull()
      .references(() => course.id),
    amountCents: integer('amount_cents').notNull(),
    status: text('status').notNull(),
    paymentMethod: text('payment_method').notNull(),
    externalTradeNo: text('external_trade_no'),
    accessDays: integer('access_days').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    confirmedBy: text('confirmed_by').references(() => user.id),
    paidAt: integer('paid_at', { mode: 'timestamp_ms' }),
    cancelledAt: integer('cancelled_at', { mode: 'timestamp_ms' }),
    refundedBy: text('refunded_by').references(() => user.id),
    refundedAt: integer('refunded_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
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
    id: text('id').primaryKey(),
    // Expand-and-contract: nullable until backfill completes; new rows must set it.
    courseId: text('course_id').references(() => course.id),
    name: text('name').notNull(),
    // Legacy mirror columns; the published assignment version is the source of truth.
    contentHtml: text('content_html').notNull().default(''),
    contentText: text('content_text').notNull().default(''),
    currentVersionId: text('current_version_id').references(
      (): AnySQLiteColumn => assignmentVersion.id
    ),
    publishedVersionId: text('published_version_id').references(
      (): AnySQLiteColumn => assignmentVersion.id
    ),
    availableFrom: integer('available_from', { mode: 'timestamp_ms' }),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }),
    maxAttempts: integer('max_attempts'),
    createdBy: text('created_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignment.id),
    versionNo: integer('version_no').notNull(),
    name: text('name').notNull(),
    contentDoc: text('content_doc', { mode: 'json' }).notNull(),
    documentSchemaVersion: integer('document_schema_version')
      .notNull()
      .default(1),
    changeNote: text('change_note'),
    // Nullable only for backfilled historical versions; services require it.
    createdBy: text('created_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    assignmentVersionId: text('assignment_version_id')
      .notNull()
      .references(() => assignmentVersion.id),
    assetId: text('asset_id')
      .notNull()
      .references(() => mediaAsset.id),
    type: text('type').notNull(),
    title: text('title'),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lesson.id),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignment.id),
    sortOrder: integer('sort_order').default(0).notNull(),
    // Nullable only for backfilled historical links; services require it.
    createdBy: text('created_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    unlockDay: integer('unlock_day').default(1).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    chapterId: text('chapter_id')
      .notNull()
      .references(() => chapter.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    videoAssetId: text('video_asset_id'),
    assignmentId: text('assignment_id').references(() => assignment.id),
    isRequired: integer('is_required', { mode: 'boolean' })
      .default(true)
      .notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lesson.id),
    completed: integer('completed', { mode: 'boolean' })
      .default(false)
      .notNull(),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
    lastActivityAt: integer('last_activity_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lesson.id),
    positionSeconds: integer('position_seconds').default(0).notNull(),
    durationSeconds: integer('duration_seconds'),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    bucketClass: text('bucket_class').notNull(),
    title: text('title').notNull().default(''),
    sourceKey: text('source_key').notNull(),
    manifestKey: text('manifest_key'),
    originalName: text('original_name'),
    mimeType: text('mime_type'),
    sha256: text('sha256'),
    createdBy: text('created_by').references(() => user.id),
    ownerUserId: text('owner_user_id').references(() => user.id),
    pendingExpiresAt: integer('pending_expires_at', {
      mode: 'timestamp_ms',
    }),
    status: text('status').notNull(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    durationSeconds: integer('duration_seconds'),
    sizeBytes: integer('size_bytes'),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('idx_media_asset_status_created').on(table.status, table.createdAt),
    index('idx_media_asset_bucket_status').on(table.bucketClass, table.status),
  ]
);

export const mediaUploadRequest = table(
  'media_upload_request',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id')
      .notNull()
      .references(() => user.id),
    endpointScope: text('endpoint_scope').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    preflightHash: text('preflight_hash'),
    requestHash: text('request_hash'),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    responseStatus: integer('response_status'),
    responseJson: text('response_json'),
    leaseExpiresAt: integer('lease_expires_at', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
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
    id: text('id').primaryKey(),
    actorId: text('actor_id')
      .notNull()
      .references(() => user.id),
    kind: text('kind').notNull(),
    assetId: text('asset_id').references(() => mediaAsset.id),
    bucketClass: text('bucket_class').notNull(),
    sourceKey: text('source_key').notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    declaredSizeBytes: integer('declared_size_bytes'),
    status: text('status').notNull(),
    uploadId: text('upload_id'),
    scopeType: text('scope_type').notNull(),
    scopeId: text('scope_id').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    confirmedAt: integer('confirmed_at', { mode: 'timestamp_ms' }),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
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
    workerName: text('worker_name').primaryKey(),
    workerId: text('worker_id').notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
    metadataJson: text('metadata_json'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('idx_worker_heartbeat_last_seen').on(table.lastSeenAt)]
);

export const storageCapacitySnapshot = table(
  'storage_capacity_snapshot',
  {
    id: text('id').primaryKey(),
    publicAssetsBytes: integer('public_assets_bytes').notNull(),
    courseMediaBytes: integer('course_media_bytes').notNull(),
    attachmentsBytes: integer('attachments_bytes').notNull(),
    backupsBytes: integer('backups_bytes').notNull(),
    totalBytes: integer('total_bytes').notNull(),
    collectedAt: integer('collected_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
  },
  (table) => [
    index('idx_storage_capacity_collected').on(table.collectedAt, table.id),
  ]
);

export const mediaJob = table(
  'media_job',
  {
    id: text('id').primaryKey(),
    assetId: text('asset_id')
      .notNull()
      .references(() => mediaAsset.id),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: integer('lease_expires_at', { mode: 'timestamp_ms' }),
    // 非最终失败后的下一次自动重试最早时间（指数退避），NULL 表示可立即领取。
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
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
    id: text('id').primaryKey(),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignment.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    attemptNo: integer('attempt_no').notNull(),
    contentHtml: text('content_html').notNull(),
    // Expand-and-contract: nullable until backfill completes; new rows must set it.
    // Frozen spec §12: Tiptap JSON submission body is the target source of
    // truth; contentHtml stays as a server-generated compatibility projection.
    contentDoc: text('content_doc', { mode: 'json' }),
    documentSchemaVersion: integer('document_schema_version')
      .notNull()
      .default(1),
    assignmentVersionId: text('assignment_version_id').references(
      () => assignmentVersion.id
    ),
    isLate: integer('is_late', { mode: 'boolean' }).default(false).notNull(),
    submittedAt: integer('submitted_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    submissionId: text('submission_id')
      .notNull()
      .references(() => submission.id),
    assetId: text('asset_id')
      .notNull()
      .references(() => mediaAsset.id),
    originalName: text('original_name').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    submissionId: text('submission_id')
      .notNull()
      .references(() => submission.id),
    reviewerId: text('reviewer_id')
      .notNull()
      .references(() => user.id),
    grade: integer('grade').notNull(),
    feedback: text('feedback').notNull(),
    // Rich feedback source of truth; legacy plain-text feedback is mirrored.
    feedbackDoc: text('feedback_doc', { mode: 'json' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    invalidatedAt: integer('invalidated_at', { mode: 'timestamp_ms' }),
    invalidatedBy: text('invalidated_by').references(() => user.id),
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
    id: text('id').primaryKey(),
    key: text('key').notNull().unique(),
    draftJson: text('draft_json').notNull().default('{}'),
    schemaVersion: integer('schema_version').notNull().default(1),
    version: integer('version').notNull().default(0),
    publishedVersion: integer('published_version'),
    updatedBy: text('updated_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('idx_site_content_key_version').on(table.key, table.version),
  ]
);

export const siteContentVersion = table(
  'site_content_version',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => siteContentDocument.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    contentJson: text('content_json').notNull(),
    publishedBy: text('published_by').references(() => user.id),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    sourceVersionId: text('source_version_id'),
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
    id: text('id').primaryKey(),
    category: text('category').notNull(),
    classification: text('classification').notNull(),
    title: text('title').notNull(),
    client: text('client').notNull(),
    completedMonth: text('completed_month').notNull(),
    lead: text('lead').notNull(),
    coverImageAssetId: text('cover_image_asset_id').references(
      () => mediaAsset.id
    ),
    videoAssetId: text('video_asset_id').references(() => mediaAsset.id),
    overview: text('overview').notNull(),
    sectionsJson: text('sections_json').notNull().default('[]'),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    location: text('location').notNull(),
    experience: text('experience').notNull(),
    education: text('education').notNull(),
    honors: text('honors').notNull(),
    bio: text('bio').notNull(),
    experienceItemsJson: text('experience_items_json').notNull().default('[]'),
    portraitImageAssetId: text('portrait_image_asset_id').references(
      () => mediaAsset.id
    ),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    memberId: text('member_id')
      .notNull()
      .references(() => teamMember.id, { onDelete: 'cascade' }),
    caseId: text('case_id')
      .notNull()
      .references(() => portfolioCase.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').default(0).notNull(),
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
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    logoImageAssetId: text('logo_image_asset_id').references(
      () => mediaAsset.id
    ),
    websiteUrl: text('website_url'),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    logoImageAssetId: text('logo_image_asset_id').references(
      () => mediaAsset.id
    ),
    url: text('url'),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    company: text('company').notNull().default(''),
    service: text('service').notNull(),
    budget: text('budget').notNull().default(''),
    message: text('message').notNull().default(''),
    dedupeKey: text('dedupe_key').notNull(),
    ipHash: text('ip_hash').notNull(),
    isRead: integer('is_read', { mode: 'boolean' }).default(false).notNull(),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
    notificationStatus: text('notification_status')
      .default('pending')
      .notNull(),
    notificationErrorCode: text('notification_error_code'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    purgeAfter: integer('purge_after', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    ipHash: text('ip_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
  },
  (table) => [
    index('idx_inquiry_attempt_ip_created').on(table.ipHash, table.createdAt),
    index('idx_inquiry_attempt_created').on(table.createdAt),
  ]
);

export const rateLimitEvent = table(
  'rate_limit_event',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
  },
  (table) => [
    index('idx_rate_limit_event_key_created').on(table.key, table.createdAt),
  ]
);

export const auditLog = table(
  'audit_log',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').references(() => user.id),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    beforeJson: text('before_json'),
    afterJson: text('after_json'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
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
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    severity: text('severity').notNull(),
    status: text('status').default('open').notNull(),
    message: text('message').notNull(),
    detectedAt: integer('detected_at', { mode: 'timestamp_ms' })
      .default(sqliteNowMs)
      .notNull(),
    resolvedBy: text('resolved_by').references(() => user.id),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    title: text('title').notNull(),
    status: text('status').notNull().default('open'), // open | replied | closed
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index('idx_ticket_user').on(t.userId),
    index('idx_ticket_status').on(t.status),
  ]
);

export const ticketMessage = table(
  'ticket_message',
  {
    id: text('id').primaryKey(),
    ticketId: text('ticket_id')
      .notNull()
      .references(() => ticket.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    role: text('role').notNull().default('user'), // user | admin
    content: text('content').notNull(),
    attachments: text('attachments').notNull().default('[]'), // JSON array of image URLs
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index('idx_ticket_message_ticket').on(t.ticketId)]
);

export type Ticket = typeof ticket.$inferSelect;
export type NewTicket = typeof ticket.$inferInsert;
export type TicketMessage = typeof ticketMessage.$inferSelect;
export type NewTicketMessage = typeof ticketMessage.$inferInsert;

// ─── Custom tables ───────────────────────────────────────────────────────────
// Add your own tables below this line.

// ─── Invite Codes ────────────────────────────────────────────────────────────

export const inviteCode = table(
  'invite_code',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    maxUses: integer('max_uses').notNull().default(1),
    usedCount: integer('used_count').notNull().default(0),
    trialDays: integer('trial_days').notNull().default(15),
    note: text('note').default(''),
    createdBy: text('created_by').references(() => user.id),
    expiresAt: integer('expires_at', { mode: 'timestamp' }),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index('idx_invite_code_code').on(t.code)]
);

export const userInvite = table(
  'user_invite',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    inviteCodeId: text('invite_code_id')
      .notNull()
      .references(() => inviteCode.id),
    activatedAt: integer('activated_at', { mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
    trialEndsAt: integer('trial_ends_at', { mode: 'timestamp' }).notNull(),
  },
  (t) => [
    index('idx_user_invite_user').on(t.userId),
    index('idx_user_invite_code').on(t.inviteCodeId),
  ]
);

export type InviteCode = typeof inviteCode.$inferSelect;
export type NewInviteCode = typeof inviteCode.$inferInsert;
export type UserInvite = typeof userInvite.$inferSelect;
export type NewUserInvite = typeof userInvite.$inferInsert;
