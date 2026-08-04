/**
 * Settings definitions — tabs, groups, and fields.
 *
 * This drives the admin settings UI. Add new settings here
 * and they'll automatically appear in the admin panel.
 */

export interface Setting {
  name: string;
  title: string;
  type: 'text' | 'password' | 'textarea' | 'number' | 'switch' | 'select';
  placeholder?: string;
  options?: { label: string; value: string }[];
  tip?: string;
  min?: number;
  step?: number;
  group: string;
  tab: string;
  defaultValue?: string;
}

export interface SettingGroup {
  name: string;
  title: string;
  description?: string;
  tab: string;
}

export interface SettingTab {
  name: string;
  title: string;
}

export function getSettingTabs(): SettingTab[] {
  return [
    { name: 'general', title: '基础信息' },
    { name: 'auth', title: '认证' },
    { name: 'payment', title: '支付' },
    { name: 'email', title: '邮件' },
    { name: 'storage', title: '存储' },
    { name: 'ai', title: 'AI' },
    { name: 'analytics', title: '统计' },
    { name: 'customer_service', title: '客服' },
    { name: 'custom', title: '自定义' },
  ];
}

export function getSettingGroups(): SettingGroup[] {
  return [
    // General
    {
      name: 'appinfo',
      title: '基础信息',
      description: '应用的基础信息',
      tab: 'general',
    },
    {
      name: 'user_role',
      title: '用户角色',
      description: '新用户的默认角色',
      tab: 'general',
    },
    {
      name: 'credit',
      title: '积分',
      description: '新用户的初始积分',
      tab: 'general',
    },
    // Auth
    {
      name: 'email_auth',
      title: '邮箱认证',
      description: '邮箱/密码认证',
      tab: 'auth',
    },
    {
      name: 'google_auth',
      title: 'Google 登录',
      description: 'Google OAuth 登录',
      tab: 'auth',
    },
    {
      name: 'github_auth',
      title: 'GitHub 登录',
      description: 'GitHub OAuth 登录',
      tab: 'auth',
    },

    // Payment
    {
      name: 'basic_payment',
      title: '基础支付',
      description: '支付通用设置',
      tab: 'payment',
    },
    {
      name: 'stripe',
      title: 'Stripe',
      description: 'Stripe 支付网关',
      tab: 'payment',
    },
    {
      name: 'creem',
      title: 'Creem',
      description: 'Creem 支付网关',
      tab: 'payment',
    },
    {
      name: 'paypal',
      title: 'PayPal',
      description: 'PayPal 支付网关',
      tab: 'payment',
    },
    {
      name: 'alipay',
      title: '支付宝',
      description: '支付宝原生支付网关',
      tab: 'payment',
    },
    {
      name: 'wechat',
      title: '微信支付',
      description: '微信支付原生网关',
      tab: 'payment',
    },

    // Email
    {
      name: 'email_general',
      title: '通用',
      description: '邮件服务商选择',
      tab: 'email',
    },
    {
      name: 'resend',
      title: 'Resend',
      description: 'Resend 邮件服务',
      tab: 'email',
    },
    {
      name: 'cloudflare_email',
      title: 'Cloudflare 邮件',
      description: 'Cloudflare 邮件服务',
      tab: 'email',
    },

    // Storage
    {
      name: 'r2',
      title: '对象存储 R2 / S3',
      description: '对象存储配置',
      tab: 'storage',
    },

    // AI
    {
      name: 'openai',
      title: 'OpenAI',
      description: 'OpenAI（或兼容）API',
      tab: 'ai',
    },
    {
      name: 'anthropic',
      title: 'Anthropic',
      description: 'Anthropic Claude 接口',
      tab: 'ai',
    },
    {
      name: 'replicate',
      title: 'Replicate',
      description: 'Replicate AI 接口',
      tab: 'ai',
    },
    { name: 'fal', title: 'Fal', description: 'Fal AI 接口', tab: 'ai' },

    // Analytics
    {
      name: 'google_analytics',
      title: 'Google Analytics',
      description: '使用配置的 Measurement ID 注入 gtag.js',
      tab: 'analytics',
    },
    {
      name: 'plausible',
      title: 'Plausible',
      description: '为自建或云端 Plausible 注入 plausible.js',
      tab: 'analytics',
    },

    // Customer Service
    {
      name: 'crisp',
      title: 'Crisp',
      description: 'Crisp 在线客服组件',
      tab: 'customer_service',
    },
    {
      name: 'tawk',
      title: 'Tawk.to',
      description: 'Tawk.to 在线客服组件',
      tab: 'customer_service',
    },
  ];
}

export function getSettings(): Setting[] {
  return [
    // ─── General / App Info ──────────────────────────────────────────
    {
      name: 'app_name',
      title: '应用名称',
      type: 'text',
      placeholder: '我的应用',
      group: 'appinfo',
      tab: 'general',
    },
    {
      name: 'app_description',
      title: '应用简介',
      type: 'textarea',
      placeholder: '更快上线你的 SaaS 产品',
      group: 'appinfo',
      tab: 'general',
    },
    {
      name: 'app_url',
      title: '应用网址',
      type: 'text',
      placeholder: 'https://example.com',
      group: 'appinfo',
      tab: 'general',
    },

    // ─── General / User Roles ────────────────────────────────────────
    {
      name: 'initial_role_enabled',
      title: '新用户自动分配角色',
      type: 'switch',
      group: 'user_role',
      tab: 'general',
    },
    {
      name: 'initial_role_name',
      title: '默认角色名称',
      type: 'text',
      placeholder: 'teacher',
      group: 'user_role',
      tab: 'general',
    },

    // ─── General / Credits ───────────────────────────────────────────
    {
      name: 'initial_credits_enabled',
      title: '注册时赠送积分',
      type: 'switch',
      group: 'credit',
      tab: 'general',
    },
    {
      name: 'initial_credits_amount',
      title: '积分数量',
      type: 'number',
      placeholder: '100',
      group: 'credit',
      tab: 'general',
    },
    {
      name: 'initial_credits_valid_days',
      title: '有效天数',
      type: 'number',
      placeholder: '365',
      group: 'credit',
      tab: 'general',
    },
    {
      name: 'initial_credits_description',
      title: '积分说明',
      type: 'text',
      placeholder: '新用户欢迎礼',
      group: 'credit',
      tab: 'general',
    },

    // ─── Auth / Email ────────────────────────────────────────────────
    {
      name: 'email_auth_enabled',
      title: '启用邮箱登录',
      type: 'switch',
      group: 'email_auth',
      tab: 'auth',
      defaultValue: 'true',
    },
    {
      name: 'email_verification_enabled',
      title: '注册时要求邮箱验证',
      type: 'switch',
      group: 'email_auth',
      tab: 'auth',
      defaultValue: 'true',
    },
    {
      name: 'invite_code_required',
      title: '注册时要求邀请码',
      type: 'switch',
      group: 'email_auth',
      tab: 'auth',
      defaultValue: 'false',
    },

    // ─── Auth / Google ───────────────────────────────────────────────
    {
      name: 'google_auth_enabled',
      title: '启用 Google 登录',
      type: 'switch',
      group: 'google_auth',
      tab: 'auth',
    },
    {
      name: 'google_one_tap_enabled',
      title: '启用 Google One Tap',
      type: 'switch',
      group: 'google_auth',
      tab: 'auth',
      tip: '向未登录访客展示 Google One Tap 提示，需要配置 Client ID。',
    },
    {
      name: 'google_client_id',
      title: '客户端 ID',
      type: 'text',
      placeholder: 'xxx.apps.googleusercontent.com',
      group: 'google_auth',
      tab: 'auth',
    },
    {
      name: 'google_client_secret',
      title: '客户端密钥',
      type: 'password',
      placeholder: 'GOCSPX-xxx',
      group: 'google_auth',
      tab: 'auth',
    },

    // ─── Auth / GitHub ───────────────────────────────────────────────
    {
      name: 'github_auth_enabled',
      title: '启用 GitHub 登录',
      type: 'switch',
      group: 'github_auth',
      tab: 'auth',
    },
    {
      name: 'github_client_id',
      title: '客户端 ID',
      type: 'text',
      placeholder: 'Ov23xxx',
      group: 'github_auth',
      tab: 'auth',
    },
    {
      name: 'github_client_secret',
      title: '客户端密钥',
      type: 'password',
      placeholder: 'xxx',
      group: 'github_auth',
      tab: 'auth',
    },

    // ─── Payment / Basic ─────────────────────────────────────────────
    {
      name: 'select_payment_enabled',
      title: '展示支付方式选择器',
      type: 'switch',
      group: 'basic_payment',
      tab: 'payment',
    },
    {
      name: 'default_payment_provider',
      title: '默认支付服务商',
      type: 'select',
      options: [
        { label: 'Stripe', value: 'stripe' },
        { label: 'Creem', value: 'creem' },
        { label: 'PayPal', value: 'paypal' },
        { label: '支付宝', value: 'alipay' },
        { label: '微信支付', value: 'wechat' },
      ],
      group: 'basic_payment',
      tab: 'payment',
    },

    // ─── Payment / Stripe ────────────────────────────────────────────
    {
      name: 'stripe_enabled',
      title: '启用 Stripe',
      type: 'switch',
      group: 'stripe',
      tab: 'payment',
    },
    {
      name: 'stripe_publishable_key',
      title: '发布密钥',
      type: 'text',
      placeholder: 'pk_xxx',
      group: 'stripe',
      tab: 'payment',
    },
    {
      name: 'stripe_secret_key',
      title: '私有密钥',
      type: 'password',
      placeholder: 'sk_xxx',
      group: 'stripe',
      tab: 'payment',
    },
    {
      name: 'stripe_signing_secret',
      title: 'Webhook 签名密钥',
      type: 'password',
      placeholder: 'whsec_xxx',
      group: 'stripe',
      tab: 'payment',
    },

    // ─── Payment / Creem ─────────────────────────────────────────────
    {
      name: 'creem_enabled',
      title: '启用 Creem',
      type: 'switch',
      group: 'creem',
      tab: 'payment',
    },
    {
      name: 'creem_environment',
      title: '环境',
      type: 'select',
      options: [
        { label: '沙箱', value: 'sandbox' },
        { label: '生产', value: 'production' },
      ],
      group: 'creem',
      tab: 'payment',
      defaultValue: 'sandbox',
    },
    {
      name: 'creem_api_key',
      title: 'API 密钥',
      type: 'password',
      placeholder: 'creem_xxx',
      group: 'creem',
      tab: 'payment',
    },
    {
      name: 'creem_signing_secret',
      title: '签名密钥',
      type: 'password',
      placeholder: 'whsec_xxx',
      group: 'creem',
      tab: 'payment',
    },
    {
      name: 'creem_product_ids_mapping',
      title: '商品 ID 映射',
      type: 'textarea',
      placeholder: '{"starter_monthly": "prod_xxx"}',
      tip: '将定价目录中的 product_id 映射到 Creem 中创建的商品 ID，必须是合法的 JSON 对象。',
      group: 'creem',
      tab: 'payment',
    },
    {
      name: 'creem_test_amount',
      title: '测试金额（美分）',
      type: 'number',
      placeholder: '留空使用实际金额，填 1 则支付 $0.01',
      group: 'creem',
      tab: 'payment',
    },

    // ─── Payment / PayPal ────────────────────────────────────────────
    {
      name: 'paypal_enabled',
      title: '启用 PayPal',
      type: 'switch',
      group: 'paypal',
      tab: 'payment',
    },
    {
      name: 'paypal_client_id',
      title: '客户端 ID',
      type: 'text',
      placeholder: 'xxx',
      group: 'paypal',
      tab: 'payment',
    },
    {
      name: 'paypal_client_secret',
      title: '客户端密钥',
      type: 'password',
      placeholder: 'xxx',
      group: 'paypal',
      tab: 'payment',
    },
    {
      name: 'paypal_webhook_id',
      title: 'Webhook 标识',
      type: 'text',
      placeholder: 'xxx',
      group: 'paypal',
      tab: 'payment',
    },
    {
      name: 'paypal_environment',
      title: '环境',
      type: 'select',
      options: [
        { label: '沙箱', value: 'sandbox' },
        { label: '生产', value: 'live' },
      ],
      group: 'paypal',
      tab: 'payment',
    },
    {
      name: 'paypal_test_amount',
      title: '测试金额（美分）',
      type: 'number',
      placeholder: '留空使用实际金额，填 1 则支付 $0.01',
      group: 'paypal',
      tab: 'payment',
    },

    // ─── Payment / Alipay ─────────────────────────────────────────────
    {
      name: 'alipay_enabled',
      title: '启用支付宝',
      type: 'switch',
      group: 'alipay',
      tab: 'payment',
    },
    {
      name: 'alipay_app_id',
      title: '应用 ID',
      type: 'text',
      placeholder: '2021xxx',
      group: 'alipay',
      tab: 'payment',
    },
    {
      name: 'alipay_private_key',
      title: '应用私钥（RSA2）',
      type: 'textarea',
      placeholder: 'MIIEvQIBADANBgkq...',
      group: 'alipay',
      tab: 'payment',
    },
    {
      name: 'alipay_public_key',
      title: '支付宝公钥',
      type: 'textarea',
      placeholder: 'MIIBIjANBgkq...',
      group: 'alipay',
      tab: 'payment',
    },
    {
      name: 'alipay_notify_url',
      title: '异步通知地址（Webhook）',
      type: 'text',
      placeholder: 'https://hersoul.cn/api/payment/notify/alipay',
      group: 'alipay',
      tab: 'payment',
    },
    {
      name: 'alipay_test_amount',
      title: 'Test amount (分)',
      type: 'number',
      placeholder: '留空使用实际金额，填 1 则支付 ¥0.01',
      group: 'alipay',
      tab: 'payment',
    },

    // ─── Payment / WeChat Pay ───────────────────────────────────────
    {
      name: 'wechat_enabled',
      title: '启用微信支付',
      type: 'switch',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_app_id',
      title: '应用 AppID',
      type: 'text',
      placeholder: 'wx1234567890',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_mch_id',
      title: '商户号（Merchant ID）',
      type: 'text',
      placeholder: '1900000001',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_api_v3_key',
      title: 'APIv3 密钥（32 位）',
      type: 'password',
      placeholder: '32 chars',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_private_key',
      title: '商户私钥（PEM）',
      type: 'textarea',
      placeholder: 'MIIEvgIBADANBgkq...',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_serial_no',
      title: '证书序列号',
      type: 'text',
      placeholder: 'xxx',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_notify_url',
      title: '异步通知地址（Webhook）',
      type: 'text',
      placeholder: 'https://hersoul.cn/api/payment/notify/wechat',
      group: 'wechat',
      tab: 'payment',
    },
    {
      name: 'wechat_test_amount',
      title: 'Test amount (分)',
      type: 'number',
      placeholder: '留空使用实际金额，填 1 则支付 ¥0.01',
      group: 'wechat',
      tab: 'payment',
    },

    // ─── Email / General ────────────────────────────────────────────
    {
      name: 'email_provider',
      title: '邮件服务商',
      type: 'select',
      options: [
        { label: 'Resend', value: 'resend' },
        { label: 'Cloudflare 邮件', value: 'cloudflare' },
      ],
      group: 'email_general',
      tab: 'email',
      defaultValue: 'resend',
    },

    // ─── Email / Resend ──────────────────────────────────────────────
    {
      name: 'resend_api_key',
      title: 'API 密钥',
      type: 'password',
      placeholder: 're_xxx',
      group: 'resend',
      tab: 'email',
    },
    {
      name: 'resend_sender_email',
      title: '发件邮箱',
      type: 'text',
      placeholder: 'hello@example.com',
      group: 'resend',
      tab: 'email',
    },

    // ─── Email / Cloudflare Email ────────────────────────────────────
    {
      name: 'cloudflare_email_api_token',
      title: 'API 令牌',
      type: 'password',
      placeholder: '具有 Email Send 权限的 Bearer 令牌',
      group: 'cloudflare_email',
      tab: 'email',
    },
    {
      name: 'cloudflare_email_account_id',
      title: '账户 ID',
      type: 'text',
      placeholder: 'Cloudflare 账户 ID',
      group: 'cloudflare_email',
      tab: 'email',
    },
    {
      name: 'cloudflare_email_sender_email',
      title: '发件邮箱',
      type: 'text',
      placeholder: 'hello@yourdomain.com',
      group: 'cloudflare_email',
      tab: 'email',
    },

    // ─── Storage / S3-compatible (R2/COS) ────────────────────────────
    // Keys mirror the original ShipAny Two (`r2_*`) so existing DB config is read as-is.
    {
      name: 'r2_access_key',
      title: 'S3 兼容访问密钥',
      type: 'text',
      placeholder: '',
      group: 'r2',
      tab: 'storage',
    },
    {
      name: 'r2_secret_key',
      title: 'S3 兼容私有密钥',
      type: 'password',
      placeholder: '',
      group: 'r2',
      tab: 'storage',
    },
    {
      name: 'r2_bucket_name',
      title: '存储桶名称',
      type: 'text',
      placeholder: '',
      group: 'r2',
      tab: 'storage',
    },
    {
      name: 'r2_upload_path',
      title: '上传路径',
      type: 'text',
      placeholder: 'uploads',
      tip: '文件上传路径；留空使用默认值。示例：uploads/foo/bar',
      group: 'r2',
      tab: 'storage',
    },
    {
      name: 'r2_endpoint',
      title: '接入端点',
      type: 'text',
      placeholder: 'https://<account-id>.r2.cloudflarestorage.com',
      tip: 'R2 或 COS 的 S3 端点，例如 https://cos.ap-nanjing.myqcloud.com',
      group: 'r2',
      tab: 'storage',
    },
    {
      name: 'r2_region',
      title: '区域',
      type: 'text',
      placeholder: 'auto 或 ap-nanjing',
      tip: 'Cloudflare R2 使用 auto，腾讯云 COS 使用对应区域',
      group: 'r2',
      tab: 'storage',
    },
    {
      name: 'r2_domain',
      title: '访问域名',
      type: 'text',
      placeholder: 'https://cdn.example.com',
      group: 'r2',
      tab: 'storage',
    },

    // ─── AI / OpenAI ─────────────────────────────────────────────────
    {
      name: 'openai_base_url',
      title: '接口地址',
      type: 'text',
      placeholder: 'https://api.openai.com/v1',
      group: 'openai',
      tab: 'ai',
    },
    {
      name: 'openai_api_key',
      title: 'API 密钥',
      type: 'password',
      placeholder: 'sk-xxx',
      group: 'openai',
      tab: 'ai',
    },

    // ─── AI / Anthropic ──────────────────────────────────────────────
    {
      name: 'anthropic_base_url',
      title: '接口地址',
      type: 'text',
      placeholder: 'https://api.anthropic.com',
      group: 'anthropic',
      tab: 'ai',
    },
    {
      name: 'anthropic_api_key',
      title: 'API 密钥',
      type: 'password',
      placeholder: 'sk-ant-xxx',
      group: 'anthropic',
      tab: 'ai',
    },

    // ─── AI / Replicate ──────────────────────────────────────────────
    {
      name: 'replicate_api_token',
      title: 'API 令牌',
      type: 'password',
      placeholder: 'r8_xxx',
      group: 'replicate',
      tab: 'ai',
    },

    // ─── AI / Fal ────────────────────────────────────────────────────
    {
      name: 'fal_api_key',
      title: 'API 密钥',
      type: 'password',
      placeholder: 'xxx',
      group: 'fal',
      tab: 'ai',
    },

    // ─── Analytics / Google Analytics ────────────────────────────────
    {
      name: 'google_analytics_id',
      title: '衡量 ID',
      type: 'text',
      placeholder: 'G-XXXXXXXXXX',
      group: 'google_analytics',
      tab: 'analytics',
    },

    // ─── Analytics / Plausible ───────────────────────────────────────
    {
      name: 'plausible_domain',
      title: '域名',
      type: 'text',
      placeholder: 'example.com',
      tip: '在 Plausible 控制台注册的域名',
      group: 'plausible',
      tab: 'analytics',
    },
    {
      name: 'plausible_src',
      title: '脚本地址',
      type: 'text',
      placeholder: 'https://plausible.io/js/script.js',
      tip: '云端使用 https://plausible.io/js/script.js，或填写自建地址',
      group: 'plausible',
      tab: 'analytics',
    },

    // ─── Customer Service / Crisp ───────────────────────────────────
    {
      name: 'crisp_enabled',
      title: '启用 Crisp',
      type: 'switch',
      group: 'crisp',
      tab: 'customer_service',
    },
    {
      name: 'crisp_website_id',
      title: '站点 ID',
      type: 'text',
      placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
      group: 'crisp',
      tab: 'customer_service',
    },

    // ─── Customer Service / Tawk.to ─────────────────────────────────
    {
      name: 'tawk_enabled',
      title: '启用 Tawk.to',
      type: 'switch',
      group: 'tawk',
      tab: 'customer_service',
    },
    {
      name: 'tawk_property_id',
      title: '属性 ID',
      type: 'text',
      placeholder: 'xxxxxxxxxxxxxxxxxxxxxxxx',
      group: 'tawk',
      tab: 'customer_service',
    },
    {
      name: 'tawk_widget_id',
      title: '组件 ID',
      type: 'text',
      placeholder: '1xxxxx/default',
      group: 'tawk',
      tab: 'customer_service',
    },
  ];
}
