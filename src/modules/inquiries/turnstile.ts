import { envConfigs } from '@/config';

export const TURNSTILE_ACTION = 'inquiry-submit';

export class TurnstileUnavailableError extends Error {
  readonly code = 'INQUIRY_CHALLENGE_UNAVAILABLE';
}

export type TurnstileResult = {
  success: boolean;
  hostname?: string;
  action?: string;
  errorCodes?: string[];
};

function expectedHostname() {
  if (envConfigs.turnstile_expected_hostname) {
    return envConfigs.turnstile_expected_hostname;
  }
  try {
    return new URL(envConfigs.app_url).hostname;
  } catch {
    return '';
  }
}

export async function verifyTurnstile(
  token: string,
  remoteIp?: string | null
): Promise<TurnstileResult> {
  const secret = envConfigs.turnstile_secret;
  if (!secret) throw new TurnstileUnavailableError('Turnstile secret 未配置');

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);

  let response: Response;
  try {
    response = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      }
    );
  } catch (error) {
    throw new TurnstileUnavailableError(
      error instanceof Error ? error.message : 'Turnstile 请求失败'
    );
  }

  if (!response.ok) {
    throw new TurnstileUnavailableError(`Turnstile HTTP ${response.status}`);
  }

  let result: TurnstileResult;
  try {
    result = (await response.json()) as TurnstileResult;
  } catch {
    throw new TurnstileUnavailableError('Turnstile 响应无效');
  }

  const hostname = expectedHostname();
  if (
    !result.success ||
    result.action !== TURNSTILE_ACTION ||
    !result.hostname ||
    !hostname ||
    result.hostname !== hostname
  ) {
    return result;
  }
  return result;
}

export function assertTurnstileAccepted(result: TurnstileResult) {
  const hostname = expectedHostname();
  if (
    !result.success ||
    result.action !== TURNSTILE_ACTION ||
    !result.hostname ||
    !hostname ||
    result.hostname !== hostname
  ) {
    const error = new Error('Turnstile 校验失败') as Error & { code: string };
    error.code = 'INQUIRY_CHALLENGE_INVALID';
    throw error;
  }
}
