import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthMiddleware } from 'better-auth/api';
import { oneTap } from 'better-auth/plugins';

import { db } from '@/core/db';
import { createEmailProvider } from '@/core/email/provider';
import { VerifyEmail } from '@/core/email/templates/verify-email';
import { AUTH_SECRET_PLACEHOLDER, envConfigs } from '@/config';
import * as schema from '@/config/db/schema';
import {
  getAllConfigs,
  isEmailVerificationEnabled,
} from '@/modules/config/service';
import {
  completeEmailChangeFromToken,
  isEmailChangeVerificationToken,
} from '@/modules/user/email-change-service';
import { getUuid } from '@/lib/hash';

function assertProductionAuthSecret() {
  // Only enforce at runtime in production.
  if (process.env.NODE_ENV !== 'production') return;
  const secret = envConfigs.auth_secret;
  if (!secret || secret === AUTH_SECRET_PLACEHOLDER) {
    throw new Error(
      'AUTH_SECRET is missing or still set to the development placeholder. ' +
        'Generate one with `openssl rand -base64 32` and set it before serving traffic.'
    );
  }
}

const recentVerificationEmailSentAt = new Map<string, number>();
const VERIFICATION_EMAIL_MIN_INTERVAL_MS = 60_000;

function getDatabaseProvider(provider: string): 'sqlite' | 'pg' | 'mysql' {
  switch (provider) {
    case 'sqlite':
    case 'turso':
    case 'd1':
      return 'sqlite';
    case 'postgresql':
    case 'postgres':
      return 'pg';
    case 'mysql':
      return 'mysql';
    default:
      throw new Error(`Unsupported database provider for auth: ${provider}`);
  }
}

// workerd forbids reusing TCP sockets across requests ("Cannot perform I/O on
// behalf of a different request"). drizzleAdapter(db()) bakes the postgres/
// mysql client in at construction, so a cached auth instance makes an OAuth
// callback query `verification` with the initiating request's client —
// better-auth swallows the error as please_restart_the_process. Rebuild per
// request on Workers; db() already hands out a fresh client there.
const isCloudflareWorker =
  (typeof navigator !== 'undefined' &&
    navigator.userAgent === 'Cloudflare-Workers') ||
  (typeof globalThis !== 'undefined' && 'Cloudflare' in globalThis);

const TCP_PROVIDERS = ['postgresql', 'postgres', 'mysql'];

const canCacheAuthInstance = !(
  isCloudflareWorker && TCP_PROVIDERS.includes(envConfigs.database_provider)
);

let authInstance: any;
let socialConfigsSignature = '';
let emailEnabledLoaded = true;
let emailVerificationLoaded = true;
let activeAuthConfigs: Record<string, string> | null = null;

function getSocialProviders(configs: Record<string, string>) {
  const providers: Record<string, any> = {};

  if (
    configs.google_auth_enabled === 'true' &&
    configs.google_client_id &&
    configs.google_client_secret
  ) {
    providers.google = {
      clientId: configs.google_client_id,
      clientSecret: configs.google_client_secret,
    };
  }

  if (
    configs.github_auth_enabled === 'true' &&
    configs.github_client_id &&
    configs.github_client_secret
  ) {
    providers.github = {
      clientId: configs.github_client_id,
      clientSecret: configs.github_client_secret,
    };
  }

  return providers;
}

function getSocialSignature(configs: Record<string, string>) {
  return [
    configs.google_auth_enabled || '',
    configs.google_client_id || '',
    configs.google_client_secret || '',
    configs.github_auth_enabled || '',
    configs.github_client_id || '',
    configs.github_client_secret || '',
    // Including the one-tap flag here so toggling it without changing
    // credentials still rebuilds authInstance (which owns the plugin list).
    configs.google_one_tap_enabled || '',
  ].join('|');
}

function getAuthPlugins(configs: Record<string, string> | undefined) {
  if (!configs) return [];
  const plugins: any[] = [];
  if (
    configs.google_auth_enabled === 'true' &&
    configs.google_client_id &&
    configs.google_one_tap_enabled === 'true'
  ) {
    plugins.push(oneTap());
  }
  return plugins;
}

function emailChangeVerificationPlugin() {
  return {
    id: 'floating-email-change',
    hooks: {
      before: [
        {
          matcher: (context: { path?: string }) =>
            context.path === '/verify-email',
          handler: createAuthMiddleware(async (ctx) => {
            const token =
              typeof ctx.query?.token === 'string' ? ctx.query.token : '';
            if (!token || !isEmailChangeVerificationToken(token)) return;

            try {
              await completeEmailChangeFromToken(token, ctx.request);
              return ctx.json(
                {
                  status: true,
                  message: '邮箱已更新，请使用新邮箱重新登录',
                },
                { status: 200 }
              );
            } catch (error) {
              const code = (error as { code?: unknown } | null)?.code;
              if (code === 'EMAIL_CHANGE_LINK_INVALID') {
                return ctx.json(
                  {
                    code,
                    message: '邮箱变更链接无效或已使用',
                    data: null,
                  },
                  { status: 400 }
                );
              }
              throw error;
            }
          }),
        },
      ],
    },
  };
}

export function getAuth(configs?: Record<string, string>) {
  assertProductionAuthSecret();
  const resolvedConfigs = {
    ...envConfigs,
    ...(configs ?? activeAuthConfigs ?? {}),
  };
  if (configs) activeAuthConfigs = resolvedConfigs;

  // Rebuild if any social provider credential changed
  const nextSignature = getSocialSignature(resolvedConfigs);
  if (nextSignature !== socialConfigsSignature) {
    authInstance = null;
    socialConfigsSignature = nextSignature;
  }

  // Rebuild if either auth policy flag changed.
  const nextEmailEnabled = resolvedConfigs.email_auth_enabled !== 'false';
  const emailVerificationEnabled = isEmailVerificationEnabled(resolvedConfigs);
  const nextEmailVerificationEnabled = emailVerificationEnabled;
  if (nextEmailEnabled !== emailEnabledLoaded) {
    authInstance = null;
    emailEnabledLoaded = nextEmailEnabled;
  }
  if (nextEmailVerificationEnabled !== emailVerificationLoaded) {
    authInstance = null;
    emailVerificationLoaded = nextEmailVerificationEnabled;
  }

  if (authInstance) return authInstance;

  const socialProviders = getSocialProviders(resolvedConfigs);
  const emailAndPasswordEnabled = nextEmailEnabled;
  const appName = resolvedConfigs.app_name || envConfigs.app_name;
  const appUrl = resolvedConfigs.app_url || envConfigs.app_url;
  const authUrl = resolvedConfigs.auth_url || envConfigs.auth_url || appUrl;

  const instance = betterAuth({
    appName,
    baseURL: authUrl,
    secret: envConfigs.auth_secret,
    trustedOrigins: (request) => {
      const origins: string[] = [];
      if (appUrl) origins.push(appUrl);
      try {
        const origin = request?.headers?.get?.('origin');
        if (origin && new URL(origin).hostname === 'localhost')
          origins.push(origin);
      } catch {}
      return origins;
    },
    database: drizzleAdapter(db(), {
      provider: getDatabaseProvider(envConfigs.database_provider),
      schema,
    }),
    socialProviders,
    plugins: [
      ...getAuthPlugins(resolvedConfigs),
      emailChangeVerificationPlugin(),
    ],
    user: {
      additionalFields: {
        utmSource: {
          type: 'string',
          input: false,
          required: false,
          defaultValue: '',
        },
        ip: { type: 'string', input: false, required: false, defaultValue: '' },
        locale: {
          type: 'string',
          input: false,
          required: false,
          defaultValue: '',
        },
      },
    },
    advanced: {
      database: { generateId: () => getUuid() },
    },
    emailAndPassword: {
      enabled: emailAndPasswordEnabled,
      requireEmailVerification: emailVerificationEnabled,
      autoSignIn: !emailVerificationEnabled,
      sendResetPassword: async ({ user, url }) => {
        const all = await getAllConfigs();
        const emailCtx = createEmailProvider(all);
        if (!emailCtx) {
          console.error(
            '[auth] sendResetPassword: No email provider configured'
          );
          return;
        }
        const appName = all.app_name || envConfigs.app_name;
        const greeting = user.name ? `Hi ${user.name},` : 'Hi,';
        const result = await emailCtx.provider.sendEmail({
          to: user.email,
          subject: `Reset your ${appName} password`,
          text: `${greeting}\n\nYou recently requested to reset your password for ${appName}. Use the link below to choose a new one:\n\n${url}\n\nThis link will expire in 1 hour. If you didn't request a password reset, you can safely ignore this email.`,
          html: `<p>${greeting}</p>
<p>You recently requested to reset your password for <strong>${appName}</strong>. Click the link below to choose a new one:</p>
<p><a href="${url}">Reset your password</a></p>
<p>This link will expire in 1 hour. If you didn't request a password reset, you can safely ignore this email.</p>`,
        });
        if (!result.success) {
          console.error('[auth] sendResetPassword failed:', result.error);
        }
      },
    },
    emailVerification: {
      sendOnSignUp: false,
      sendOnSignIn: false,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({
        user,
        url,
      }: {
        user: any;
        url: string;
        token: string;
      }) => {
        try {
          const key = String(user?.email || '').toLowerCase();
          const now = Date.now();
          const last = recentVerificationEmailSentAt.get(key) || 0;
          if (key && now - last < VERIFICATION_EMAIL_MIN_INTERVAL_MS) return;
          if (key) recentVerificationEmailSentAt.set(key, now);

          const all = await getAllConfigs();
          const emailCtx = createEmailProvider(all);
          if (!emailCtx) {
            console.error(
              '[auth] sendVerificationEmail: No email provider configured'
            );
            return;
          }
          const appName = all.app_name || envConfigs.app_name;
          const rawLogo = all.app_logo || '';
          const logo = /\.svg(\?|#|$)/i.test(rawLogo) ? '' : rawLogo;
          const logoUrl = logo.startsWith('http')
            ? logo
            : logo
              ? `${all.app_url || appUrl || ''}${logo.startsWith('/') ? '' : '/'}${logo}`
              : undefined;
          const result = await emailCtx.provider.sendEmail({
            to: user.email,
            subject: `Verify your email - ${appName}`,
            react: VerifyEmail({ appName, logoUrl, url }),
          });
          if (!result.success) {
            console.error('[auth] sendVerificationEmail failed:', result.error);
          }
        } catch (e) {
          console.error('[auth] sendVerificationEmail error:', e);
        }
      },
    },
    logger: { disabled: true },
  } satisfies BetterAuthOptions);

  if (canCacheAuthInstance) authInstance = instance;
  return instance;
}
