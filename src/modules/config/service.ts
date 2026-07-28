import { eq, inArray } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { config } from '@/config/db/schema';
import {
  requestAuditContext,
  writeAuditLogInTransaction,
  type AuditContext,
} from '@/modules/audit/service';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '@/lib/crypto';

import { getSettingGroups, getSettings, getSettingTabs } from './settings';

export { requestAuditContext };

export type ConfigMap = Record<string, string>;

// In-memory cache
let cachedConfigs: ConfigMap | null = null;
let cacheTime = 0;
const CACHE_TTL = 3600_000; // 1 hour

const AUTH_SENSITIVE_CONFIG_KEYS = [
  'email_auth_enabled',
  'email_verification_enabled',
  'google_auth_enabled',
  'google_one_tap_enabled',
  'google_client_id',
  'google_client_secret',
  'github_auth_enabled',
  'github_client_id',
  'github_client_secret',
] as const;

export const PUBLIC_RUNTIME_CONFIG_KEYS = [
  'app_name',
  'email_auth_enabled',
  'google_auth_enabled',
  'google_one_tap_enabled',
  'google_client_id',
  'github_auth_enabled',
  'invite_code_required',
  'password_reset_enabled',
  'select_payment_enabled',
  'default_payment_provider',
] as const;

async function materializeConfigRows(
  rows: Array<{ name: string; value: string | null }>
) {
  const result: ConfigMap = {};
  for (const row of rows) {
    if (!row.name || row.value === null || row.value === undefined) continue;
    if (isEncryptedSecret(row.value)) {
      const plain = await decryptSecret(row.value);
      if (plain === null) {
        console.warn(`[config] failed to decrypt "${row.name}", skipping`);
        continue;
      }
      result[row.name] = plain;
    } else {
      result[row.name] = row.value;
    }
  }
  return result;
}

/**
 * Get all configs from database.
 */
export async function getDbConfigs(): Promise<ConfigMap> {
  const now = Date.now();
  if (cachedConfigs && now - cacheTime < CACHE_TTL) {
    return cachedConfigs;
  }

  try {
    if (!envConfigs.database_url && envConfigs.database_provider !== 'd1') {
      return {};
    }

    const rows = await db().select().from(config);
    const result = await materializeConfigRows(rows);

    cachedConfigs = result;
    cacheTime = now;
    return result;
  } catch {
    return {};
  }
}

/**
 * Get all configs merged: env + database (database overrides env).
 */
export async function getAllConfigs(): Promise<ConfigMap> {
  const dbConfigs = await getDbConfigs();
  return { ...envConfigs, ...dbConfigs };
}

export async function getPublicRuntimeConfigs(): Promise<ConfigMap> {
  const configs = await getAllConfigs();
  const result: ConfigMap = {};
  for (const key of PUBLIC_RUNTIME_CONFIG_KEYS) {
    if (configs[key] !== undefined) result[key] = configs[key];
  }
  if (envConfigs.turnstile_site_key) {
    result.turnstile_site_key = envConfigs.turnstile_site_key;
  }
  return result;
}

/** Read authentication policy and provider switches fresh on every request. */
export async function getAuthConfigs(): Promise<ConfigMap> {
  const cached = await getAllConfigs();
  if (!envConfigs.database_url && envConfigs.database_provider !== 'd1') {
    return cached;
  }

  const result = { ...cached };
  for (const key of AUTH_SENSITIVE_CONFIG_KEYS) {
    if (key in envConfigs) result[key] = envConfigs[key] || '';
    else delete result[key];
  }
  const rows = await db()
    .select({ name: config.name, value: config.value })
    .from(config)
    .where(inArray(config.name, [...AUTH_SENSITIVE_CONFIG_KEYS]));
  return { ...result, ...(await materializeConfigRows(rows)) };
}

/**
 * Resolve the product email verification policy.
 *
 * `getAllConfigs()` already applies the required database-over-environment
 * precedence. Only an explicit false disables verification; missing or
 * malformed values fail closed to the secure default.
 */
export function isEmailVerificationEnabled(configs: ConfigMap): boolean {
  return configs.email_verification_enabled?.trim().toLowerCase() !== 'false';
}

/**
 * Keys that must never be written through the admin UI / DB config layer.
 *
 * These are infrastructure-critical or session-signing secrets that should
 * only ever come from environment variables. Allowing a compromised admin
 * (or a confused-deputy bug) to overwrite them would let an attacker rotate
 * the session-signing key out from under us, swap the database connection,
 * etc.
 */
const PROTECTED_CONFIG_KEYS: ReadonlySet<string> = new Set([
  'auth_secret',
  'database_url',
  'database_auth_token',
  'database_provider',
  'db_schema',
  'db_singleton_enabled',
  'db_max_connections',
]);

function fixedConfigKeys(): Set<string> {
  return new Set(
    getSettings()
      .map((setting) => setting.name)
      .filter((name) => !PROTECTED_CONFIG_KEYS.has(name))
  );
}

/**
 * Keys whose values are secrets: encrypted at rest in the config table and
 * masked when returned to the admin UI.
 *
 * Derived from the settings definitions (password fields + private keys),
 * plus a name-pattern fallback so env-only secrets (e.g. stripe_secret_key)
 * and future custom keys are covered without registration.
 */
const SECRET_SETTING_NAMES: ReadonlySet<string> = new Set(
  getSettings()
    .filter((s) => s.type === 'password' || s.name.endsWith('_private_key'))
    .map((s) => s.name)
);

const SECRET_KEY_PATTERN =
  /(_secret|_secret_key|_token|_password|_private_key|_api_key|_access_key|_api_v3_key)$/;

export function isSecretConfigKey(name: string): boolean {
  return SECRET_SETTING_NAMES.has(name) || SECRET_KEY_PATTERN.test(name);
}

/** Mask marker — secrets never start with bullets, so it's unambiguous. */
const MASK_PREFIX = '••••••••';

/**
 * Mask a secret for display: keep the last 4 chars when long enough to be
 * unidentifiable from them, otherwise mask entirely.
 */
export function maskConfigValue(value: string): string {
  return value.length > 8 ? MASK_PREFIX + value.slice(-4) : MASK_PREFIX;
}

/** A masked value round-tripped from the admin UI means "unchanged". */
export function isMaskedConfigValue(value: string): boolean {
  return value.startsWith(MASK_PREFIX);
}

/**
 * Save multiple configs to database (upsert). Protected keys are silently
 * dropped — see PROTECTED_CONFIG_KEYS. Masked values round-tripped from the
 * admin UI are skipped (the user didn't change them). Secret keys are
 * encrypted at rest — see SECRET_SETTING_NAMES / SECRET_KEY_PATTERN.
 */
type ConfigAudit = {
  actorId: string;
  auditContext?: AuditContext;
};

export async function saveConfigs(configs: ConfigMap, audit: ConfigAudit) {
  const allowedKeys = fixedConfigKeys();
  const clean: Array<[string, string]> = [];
  for (const [name, value] of Object.entries(configs)) {
    if (PROTECTED_CONFIG_KEYS.has(name) || !allowedKeys.has(name)) {
      throw configValidationError(`Unknown fixed config key: ${name}`);
    }
    if (typeof value !== 'string') {
      throw configValidationError(`固定配置键 ${name} 的值必须是字符串`);
    }
    if (!isMaskedConfigValue(value)) clean.push([name, value]);
  }
  if (clean.length === 0) return { changedKeys: [] as string[] };

  const changedKeys = await db().transaction(async (tx: any) => {
    const names = clean.map(([name]) => name);
    const existingRows = await tx
      .select({ name: config.name, value: config.value })
      .from(config)
      .where(inArray(config.name, names));
    const existingPlain = await materializeConfigRows(existingRows);
    const existingNames = new Set(existingRows.map((row: any) => row.name));
    const changed = clean.filter(
      ([name, value]) => existingPlain[name] !== value
    );
    if (changed.length === 0) return [];

    for (const [name, plainValue] of changed) {
      const value = isSecretConfigKey(name)
        ? await encryptSecret(plainValue)
        : plainValue;
      if (existingNames.has(name)) {
        await tx.update(config).set({ value }).where(eq(config.name, name));
      } else {
        await tx.insert(config).values({ name, value });
      }
    }

    const keys = changed.map(([name]) => name).sort();
    await writeAuditLogInTransaction(tx, {
      actorId: audit.actorId,
      action: 'config.fixed_updated',
      resourceType: 'system_config',
      resourceId: 'fixed',
      before: {
        changedKeys: keys,
        existingKeys: keys.filter((name) => existingNames.has(name)),
      },
      after: {
        changedKeys: keys,
        secretKeys: keys.filter(isSecretConfigKey),
      },
      auditContext: audit.auditContext,
    });
    return keys;
  });

  if (changedKeys.length > 0) {
    cachedConfigs = null;
    cacheTime = 0;
  }
  return { changedKeys };
}

/**
 * Get a single config value.
 */
export async function getConfig(name: string): Promise<string | undefined> {
  const configs = await getAllConfigs();
  return configs[name];
}

/**
 * Configs sanitized for the admin settings UI: protected keys removed,
 * secret values masked. Never send getAllConfigs() to a client — it
 * contains every env secret in plaintext.
 */
export async function getAdminConfigs(): Promise<ConfigMap> {
  const configs = await getAllConfigs();
  const result: ConfigMap = {};
  for (const setting of getSettings()) {
    const name = setting.name;
    if (PROTECTED_CONFIG_KEYS.has(name)) continue;
    const value = configs[name] ?? setting.defaultValue ?? '';
    result[name] =
      isSecretConfigKey(name) && value ? maskConfigValue(value) : value;
  }
  return result;
}

export async function getAdminConfigSchema() {
  const settings = getSettings().filter(
    (setting) => !PROTECTED_CONFIG_KEYS.has(setting.name)
  );
  return {
    tabs: getSettingTabs(),
    groups: getSettingGroups(),
    settings,
    values: await getAdminConfigs(),
  };
}

// --- Custom configs -------------------------------------------------------

/** Valid custom config key: letters, digits, and `_ . : -`. */
const CUSTOM_KEY_PATTERN = /^[A-Za-z0-9_.:-]+$/;

type ConfigValidationError = Error & { code: 'VALIDATION_ERROR' };

function configValidationError(message: string): ConfigValidationError {
  const error = new Error(message) as ConfigValidationError;
  error.code = 'VALIDATION_ERROR';
  return error;
}

/**
 * Keys that are "known" to the system — predefined settings plus every env
 * config key — and therefore not user-managed custom keys.
 */
function reservedConfigKeys(): Set<string> {
  return new Set<string>([
    ...getSettings().map((s) => s.name),
    ...Object.keys(envConfigs),
    ...PROTECTED_CONFIG_KEYS,
  ]);
}

export interface CustomConfig {
  key: string;
  value: string;
}

/**
 * Custom (user-defined) configs: DB-stored key/value pairs that aren't part
 * of any predefined setting or env key. Secret-like values are masked before
 * returning to the admin UI.
 */
export async function getCustomConfigs(): Promise<CustomConfig[]> {
  const reserved = reservedConfigKeys();
  const dbConfigs = await getDbConfigs();
  return Object.entries(dbConfigs)
    .filter(([name]) => !reserved.has(name))
    .map(([key, value]) => ({
      key,
      value: isSecretConfigKey(key) && value ? maskConfigValue(value) : value,
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Replace the entire set of custom configs: upsert the provided pairs and
 * delete any previously-stored custom key that's no longer present. Reserved
 * keys are rejected so the custom tab can't shadow a predefined setting.
 */
export async function replaceCustomConfigs(
  pairs: CustomConfig[],
  audit: ConfigAudit
): Promise<{ changedKeys: string[] }> {
  const reserved = reservedConfigKeys();
  const seen = new Set<string>();
  const clean: Array<[string, string]> = [];

  for (const pair of pairs) {
    const key = (pair?.key ?? '').trim();
    if (!key) continue; // skip blank rows
    if (reserved.has(key)) {
      throw configValidationError(`Reserved key not allowed: ${key}`);
    }
    if (!CUSTOM_KEY_PATTERN.test(key)) {
      throw configValidationError(`Invalid key: ${key}`);
    }
    if (seen.has(key)) {
      throw configValidationError(`Duplicate key: ${key}`);
    }
    if (typeof pair.value !== 'string') {
      throw configValidationError(
        `Custom config value must be a string: ${key}`
      );
    }
    seen.add(key);
    clean.push([key, pair.value]);
  }

  const changedKeys = await db().transaction(async (tx: any) => {
    const existingRows = await tx
      .select({ name: config.name, value: config.value })
      .from(config);
    const existingPlain = await materializeConfigRows(existingRows);
    const existingCustom = Object.keys(existingPlain).filter(
      (name) => !reserved.has(name)
    );
    const keep = new Set(clean.map(([name]) => name));
    const toDelete = existingCustom.filter((name) => !keep.has(name));
    const entries = clean.filter(
      ([name, value]) =>
        !isMaskedConfigValue(value) && existingPlain[name] !== value
    );
    const changed = [
      ...new Set([...toDelete, ...entries.map(([name]) => name)]),
    ].sort();
    if (changed.length === 0) return [];

    for (const name of toDelete) {
      await tx.delete(config).where(eq(config.name, name));
    }
    for (const [name, plainValue] of entries) {
      const value = isSecretConfigKey(name)
        ? await encryptSecret(plainValue)
        : plainValue;
      if (name in existingPlain) {
        await tx.update(config).set({ value }).where(eq(config.name, name));
      } else {
        await tx.insert(config).values({ name, value });
      }
    }

    await writeAuditLogInTransaction(tx, {
      actorId: audit.actorId,
      action: 'config.custom_replaced',
      resourceType: 'system_config',
      resourceId: 'custom',
      before: {
        changedKeys: changed,
        existingKeys: changed.filter((name) => name in existingPlain),
        removedKeys: toDelete.sort(),
      },
      after: {
        changedKeys: changed,
        secretKeys: changed.filter(isSecretConfigKey),
      },
      auditContext: audit.auditContext,
    });
    return changed;
  });

  if (changedKeys.length > 0) {
    cachedConfigs = null;
    cacheTime = 0;
  }
  return { changedKeys };
}

/**
 * Filter configs to only include public-safe keys.
 */
export function filterPublicConfigs(
  configs: ConfigMap,
  publicKeys: string[]
): ConfigMap {
  const result: ConfigMap = {};
  for (const key of publicKeys) {
    if (PROTECTED_CONFIG_KEYS.has(key) || isSecretConfigKey(key)) continue;
    if (key in configs) {
      result[key] = configs[key];
    }
  }
  return result;
}
