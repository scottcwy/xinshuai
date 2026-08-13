export const AUTH_SECRET_PLACEHOLDER =
  'fuguang-aigc-dev-secret-change-in-production';

// Isomorphic env access:
// - Public (client-visible) vars are VITE_-prefixed and read from
//   import.meta.env (statically injected into the client bundle by Vite).
// - Server-only vars (secrets) are read from process.env and resolve to ''
//   in the browser — they never reach the client bundle.
const metaEnv: Record<string, string | undefined> =
  (import.meta as any).env ?? {};
const procEnv: Record<string, string | undefined> =
  typeof process !== 'undefined' && process.env ? process.env : {};

const publicEnv = (key: string) => metaEnv[key] ?? procEnv[key];

export const envConfigs: Record<string, string> = {
  // App (public)
  app_url: publicEnv('VITE_APP_URL') ?? 'http://localhost:3000',
  app_name: publicEnv('VITE_APP_NAME') ?? '浮光 AIGC',
  app_description:
    publicEnv('VITE_APP_DESCRIPTION') ??
    '浮光 AIGC 专注于 AI 应用落地、商业影像与知识学习。',
  app_logo: publicEnv('VITE_APP_LOGO') ?? '/logo.png',

  // Database
  database_url: procEnv.DATABASE_URL ?? '',
  database_auth_token: procEnv.DATABASE_AUTH_TOKEN ?? '',
  database_provider: procEnv.DATABASE_PROVIDER ?? 'postgres',
  db_schema: procEnv.DB_SCHEMA ?? 'public',
  db_singleton_enabled: procEnv.DB_SINGLETON_ENABLED ?? 'false',
  db_max_connections: procEnv.DB_MAX_CONNECTIONS ?? '1',

  // Auth
  auth_url: procEnv.AUTH_URL ?? publicEnv('VITE_APP_URL') ?? '',
  auth_secret: procEnv.AUTH_SECRET ?? '',
  // Auth policy: database Settings override this environment fallback.
  email_verification_enabled: procEnv.EMAIL_VERIFICATION_ENABLED ?? '',

  // Payment - Stripe
  stripe_secret_key: procEnv.STRIPE_SECRET_KEY ?? '',
  stripe_publishable_key: procEnv.STRIPE_PUBLISHABLE_KEY ?? '',
  stripe_signing_secret: procEnv.STRIPE_SIGNING_SECRET ?? '',

  // Payment - PayPal
  paypal_client_id: procEnv.PAYPAL_CLIENT_ID ?? '',
  paypal_client_secret: procEnv.PAYPAL_CLIENT_SECRET ?? '',
  paypal_webhook_id: procEnv.PAYPAL_WEBHOOK_ID ?? '',
  paypal_environment: procEnv.PAYPAL_ENVIRONMENT ?? 'production',

  // Payment - Alipay
  alipay_app_id: procEnv.ALIPAY_APP_ID ?? '',
  alipay_private_key: procEnv.ALIPAY_PRIVATE_KEY ?? '',
  alipay_public_key: procEnv.ALIPAY_PUBLIC_KEY ?? '',
  alipay_notify_url: procEnv.ALIPAY_NOTIFY_URL ?? '',

  // Payment - WeChat Pay
  wechat_app_id: procEnv.WECHAT_APP_ID ?? '',
  wechat_mch_id: procEnv.WECHAT_MCH_ID ?? '',
  wechat_api_v3_key: procEnv.WECHAT_API_V3_KEY ?? '',
  wechat_private_key: procEnv.WECHAT_PRIVATE_KEY ?? '',
  wechat_serial_no: procEnv.WECHAT_SERIAL_NO ?? '',
  wechat_notify_url: procEnv.WECHAT_NOTIFY_URL ?? '',
  wechat_platform_cert: procEnv.WECHAT_PLATFORM_CERT ?? '',

  // Email - Resend
  resend_api_key: procEnv.RESEND_API_KEY ?? '',
  resend_sender_email:
    procEnv.RESEND_SENDER_EMAIL ?? procEnv.RESEND_EMAIL_FROM ?? '',
  // 运维告警邮件收件人（Worker 心跳等系统告警）
  ops_alert_email: procEnv.OPS_ALERT_EMAIL ?? '',

  // Storage - S3/R2 (three-bucket model)
  storage_endpoint: procEnv.STORAGE_ENDPOINT ?? '',
  storage_region: procEnv.STORAGE_REGION ?? 'auto',
  storage_access_key: procEnv.STORAGE_ACCESS_KEY ?? '',
  storage_secret_key: procEnv.STORAGE_SECRET_KEY ?? '',
  storage_bucket: procEnv.STORAGE_BUCKET ?? '',
  storage_public_domain: procEnv.STORAGE_PUBLIC_DOMAIN ?? '',
  inline_image_max_kb: procEnv.INLINE_IMAGE_MAX_KB ?? '2048',

  // Storage - separate S3-compatible buckets (Media + Attachments)
  // R2_* names are kept for backwards compatibility with existing deployments.
  r2_region: procEnv.R2_REGION ?? procEnv.STORAGE_REGION ?? 'auto',
  r2_public_bucket: procEnv.R2_PUBLIC_BUCKET ?? '',
  r2_public_endpoint: procEnv.R2_PUBLIC_ENDPOINT ?? '',
  r2_public_domain: procEnv.R2_PUBLIC_DOMAIN ?? '',
  r2_public_access_key: procEnv.R2_PUBLIC_ACCESS_KEY ?? '',
  r2_public_secret_key: procEnv.R2_PUBLIC_SECRET_KEY ?? '',
  r2_public_region: procEnv.R2_PUBLIC_REGION ?? procEnv.R2_REGION ?? 'auto',
  r2_private_bucket: procEnv.R2_PRIVATE_BUCKET ?? '',
  r2_private_endpoint: procEnv.R2_PRIVATE_ENDPOINT ?? '',
  r2_private_access_key: procEnv.R2_PRIVATE_ACCESS_KEY ?? '',
  r2_private_secret_key: procEnv.R2_PRIVATE_SECRET_KEY ?? '',
  r2_private_region: procEnv.R2_PRIVATE_REGION ?? procEnv.R2_REGION ?? 'auto',
  r2_backup_bucket: procEnv.R2_BACKUP_BUCKET ?? '',
  r2_backup_endpoint: procEnv.R2_BACKUP_ENDPOINT ?? '',
  r2_backup_access_key: procEnv.R2_BACKUP_ACCESS_KEY ?? '',
  r2_backup_secret_key: procEnv.R2_BACKUP_SECRET_KEY ?? '',
  r2_backup_region: procEnv.R2_BACKUP_REGION ?? procEnv.R2_REGION ?? 'auto',

  // Media
  media_temp_dir: procEnv.MEDIA_TEMP_DIR ?? '/opt/staraigc/tmp/media',
  media_clamav_host: procEnv.MEDIA_CLAMAV_HOST ?? 'clamav',
  media_clamav_port: procEnv.MEDIA_CLAMAV_PORT ?? '3310',
  media_playback_secret: procEnv.MEDIA_PLAYBACK_SECRET ?? '',
  media_ffmpeg_path: procEnv.MEDIA_FFMPEG_PATH ?? 'ffmpeg',
  media_ffprobe_path: procEnv.MEDIA_FFPROBE_PATH ?? 'ffprobe',
  // Learner assignment media access rate limit (per user, per hour);
  // e2e raises it via env so the parallel suite cannot exhaust the budget.
  assignment_media_access_rate_limit:
    procEnv.ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT ?? '',

  // COS direct video upload (assignment media; browser slice upload with STS)
  cos_bucket: procEnv.COS_BUCKET ?? '',
  cos_region: procEnv.COS_REGION ?? '',
  cos_secret_id: procEnv.COS_SECRET_ID ?? '',
  cos_secret_key: procEnv.COS_SECRET_KEY ?? '',
  // Missing STS endpoint must fail closed in the shared COS validator.
  cos_sts_endpoint: procEnv.COS_STS_ENDPOINT ?? '',
  // Assignment video upload provider. Runtime defaults to COS for existing
  // deployments; production Compose/preflight requires an explicit COS value.
  assignment_video_upload_provider:
    procEnv.ASSIGNMENT_VIDEO_UPLOAD_PROVIDER ?? 'cos',

  // AI
  // OpenAI / Anthropic are admin-panel-only (like Gemini/Fal). No env fallback:
  // OPENAI_API_KEY / ANTHROPIC_API_KEY are common ambient vars, and falling back
  // to them would let the admin "Test" silently pass on the machine's own key.
  replicate_api_token: procEnv.REPLICATE_API_TOKEN ?? '',

  // AI Hot RSS
  ai_hot_rss_url:
    procEnv.AI_HOT_RSS_URL ?? 'https://aihot.virxact.com/feed.xml',

  // Locale (public)
  locale: publicEnv('VITE_DEFAULT_LOCALE') ?? 'zh',
};
