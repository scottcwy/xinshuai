import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import { authClient, signIn, useSession } from '@/core/auth/client';
import { Link, useRouter } from '@/core/i18n/navigation';
import { envConfigs } from '@/config';
import { apiGet } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { localizeHref } from '@/paraglide/runtime.js';
import { usePublicConfig } from '@/hooks/use-public-config';
import {
  resolvePermissions,
  type UserPermissions,
} from '@/hooks/use-user-permissions';
import { TextField } from '@/components/form-field';
import {
  AuthBadge,
  AuthBrand,
  AuthCard,
  AuthError,
  AuthShell,
  AuthSubmitButton,
} from '@/components/staraigc/auth-shell';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';

const signInSchema = z.object({
  email: z.string().email(m['common.sign.email_placeholder']()),
  password: z.string().min(1),
});

function SignInPage() {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = useSession();
  // Set right before we navigate so the already-signed-in effect doesn't also fire.
  const navigatingRef = useRef(false);
  const [error, setError] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  // redirect: client protocol, goes through auth-callback
  // callbackUrl: web page URL, goes directly after login
  const [redirectParam, setRedirectParam] = useState<string | null>(null);
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);
  const [paramsReady, setParamsReady] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRedirectParam(params.get('redirect'));
    setCallbackUrl(params.get('callbackUrl'));
    setParamsReady(true);
  }, []);

  // Allow only same-site relative paths, and never an auth page (would loop).
  const safeCallbackUrl =
    callbackUrl &&
    callbackUrl.startsWith('/') &&
    !callbackUrl.startsWith('//') &&
    !/^\/(sign-in|sign-up|verify-email)(\/|\?|$)/.test(callbackUrl)
      ? callbackUrl
      : null;

  const hasExplicitDestination = Boolean(redirectParam || safeCallbackUrl);

  const afterLoginUrl = redirectParam
    ? `/auth-callback?redirect=${encodeURIComponent(redirectParam)}`
    : safeCallbackUrl || '/learn';

  // No explicit destination: admins/teachers (admin.access) land on /admin,
  // learners on /learn. Requires an authenticated session cookie.
  async function resolveRoleHomeUrl() {
    if (hasExplicitDestination) return afterLoginUrl;
    try {
      const raw = await apiGet<UserPermissions>('/api/me/permissions');
      return resolvePermissions(raw).isAdmin ? '/admin' : '/learn';
    } catch {
      return '/learn';
    }
  }

  // Wait for query parsing so an authenticated session keeps its requested page.
  useEffect(() => {
    if (sessionPending || !paramsReady || navigatingRef.current) return;
    if (session?.user) {
      navigatingRef.current = true;
      if (hasExplicitDestination) {
        router.push(afterLoginUrl);
        return;
      }
      void apiGet<UserPermissions>('/api/me/permissions')
        .then((raw) =>
          router.push(resolvePermissions(raw).isAdmin ? '/admin' : '/learn')
        )
        .catch(() => router.push('/learn'));
    }
  }, [
    afterLoginUrl,
    hasExplicitDestination,
    paramsReady,
    router,
    session?.user,
    sessionPending,
  ]);

  // Carry callbackUrl/redirect across to sign-up so the destination survives the switch.
  const switchQuery = (() => {
    const p = new URLSearchParams();
    if (safeCallbackUrl) p.set('callbackUrl', safeCallbackUrl);
    if (redirectParam) p.set('redirect', redirectParam);
    const s = p.toString();
    return s ? `?${s}` : '';
  })();

  const configQuery = usePublicConfig();
  const configs = configQuery.data ?? {};

  const configsLoaded = configQuery.isSuccess;
  const emailEnabled = configs.email_auth_enabled !== 'false';
  const passwordResetEnabled = configs.password_reset_enabled === 'true';

  const form = useForm({
    defaultValues: { email: '', password: '' },
    validators: { onSubmit: signInSchema },
    onSubmit: async ({ value }) => {
      setError('');
      try {
        const result: any = await signIn.email({
          email: value.email,
          password: value.password,
          rememberMe,
        });
        if (result.error) {
          const status = result.error.status;
          const code = result.error.code;
          const msg = result.error.message || '';
          if (
            code === 'EMAIL_NOT_VERIFIED' ||
            (status === 403 && /not verified/i.test(msg))
          ) {
            const verifyPath = `/verify-email?sent=1&email=${encodeURIComponent(
              value.email
            )}&callbackUrl=${encodeURIComponent(afterLoginUrl)}`;
            void authClient.sendVerificationEmail({
              email: value.email,
              callbackURL: localizeHref(afterLoginUrl),
            });
            router.push(verifyPath);
            return;
          }
          setError(msg || 'Sign in failed');
        } else {
          // Hard navigation so the destination reloads with a fresh session
          // cookie — a client push would let the guard read a stale (logged-out)
          // session store and bounce straight back to /sign-in.
          navigatingRef.current = true;
          window.location.assign(localizeHref(await resolveRoleHomeUrl()));
        }
      } catch (err) {
        setError((err instanceof Error && err.message) || 'Sign in failed');
      }
    },
  });

  return (
    <AuthShell>
      <AuthCard>
        <AuthBrand appName={configs.app_name || envConfigs.app_name} />
        <div className="mee-auth-badge-wrap">
          <AuthBadge>{m['common.sign.sign_in_description']()}</AuthBadge>
        </div>
        {configsLoaded && !emailEnabled ? (
          <div className="mee-auth-info">
            <p>{m['common.sign.no_methods_title']()}</p>
            <p>{m['common.sign.no_methods_description']()}</p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              form.handleSubmit();
            }}
          >
            <FieldGroup>
              {error && <AuthError>{error}</AuthError>}

              <form.Field name="email">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['common.sign.email_title']()}
                    type="email"
                    required
                    placeholder={m['common.sign.email_placeholder']()}
                  />
                )}
              </form.Field>
              <form.Field name="password">
                {(field) => {
                  const err = field.state.meta.isTouched
                    ? (field.state.meta.errors?.[0] as any)
                    : null;
                  const errMsg =
                    err == null
                      ? null
                      : typeof err === 'string'
                        ? err
                        : err.message
                          ? String(err.message)
                          : String(err);
                  return (
                    <Field>
                      <FieldLabel htmlFor={field.name}>
                        {m['common.sign.password_title']()}
                      </FieldLabel>
                      <Input
                        id={field.name}
                        name={field.name}
                        type="password"
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                        onBlur={field.handleBlur}
                        required
                        placeholder={m['common.sign.password_placeholder']()}
                        aria-invalid={errMsg ? true : undefined}
                      />
                      {errMsg && (
                        <p className="text-destructive text-sm">{errMsg}</p>
                      )}
                    </Field>
                  );
                }}
              </form.Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold tracking-[0.2em] text-white/55 uppercase">
                  <Checkbox
                    checked={rememberMe}
                    onCheckedChange={(checked) =>
                      setRememberMe(checked === true)
                    }
                    id="rememberAccess"
                  />
                  {m['common.sign.remember_me']()}
                </label>
                {passwordResetEnabled && (
                  <Link
                    href="/forgot-password"
                    className="text-xs font-semibold tracking-[0.2em] uppercase"
                  >
                    {m['common.sign.forgot_password']()}
                  </Link>
                )}
              </div>
              <Field>
                <form.Subscribe selector={(s) => s.isSubmitting}>
                  {(isSubmitting) => (
                    <AuthSubmitButton disabled={isSubmitting}>
                      {m['common.sign.sign_in_title']()}
                    </AuthSubmitButton>
                  )}
                </form.Subscribe>
                <FieldDescription className="text-center">
                  {m['common.sign.no_account']()}{' '}
                  <Link
                    href={`/sign-up${switchQuery}`}
                    className="underline underline-offset-4"
                  >
                    {m['common.sign.sign_up_title']()}
                  </Link>
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        )}
      </AuthCard>
    </AuthShell>
  );
}

export const Route = createFileRoute('/(auth)/sign-in')({
  component: SignInPage,
});
