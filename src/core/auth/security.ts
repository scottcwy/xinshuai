import { getAuth } from '@/core/auth';

type SecurityError = Error & { code: string };

function securityError(code: string, message: string): SecurityError {
  const error = new Error(message) as SecurityError;
  error.code = code;
  return error;
}

export async function verifyCurrentPassword(
  request: Request,
  password: string
) {
  if (!password.trim()) {
    throw securityError('PASSWORD_REQUIRED', '当前密码不能为空');
  }

  try {
    const auth = getAuth();
    await auth.api.verifyPassword({
      headers: request.headers,
      body: { password },
    });
  } catch {
    throw securityError('INVALID_PASSWORD', '当前密码错误');
  }

  return true;
}
