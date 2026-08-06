import { useEffect, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import { authClient, signUp, useSession } from '@/core/auth/client';
import { Link, useRouter } from '@/core/i18n/navigation';
import { envConfigs } from '@/config';
import { apiPost } from '@/lib/api-client';
import { m } from '@/paraglide/messages.js';
import { localizeHref } from '@/paraglide/runtime.js';
import { usePublicConfig } from '@/hooks/use-public-config';
import { TextField } from '@/components/form-field';
import {
  AuthBadge,
  AuthBrand,
  AuthCard,
  AuthError,
  AuthShell,
  AuthSubmitButton,
} from '@/components/staraigc/auth-shell';
import { Field, FieldDescription, FieldGroup } from '@/components/ui/field';

const signUpSchema = z
  .object({
    name: z.string().min(1),
    email: z.string().email(m['common.sign.email_placeholder']()),
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
    inviteCode: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: m['common.sign.password_mismatch'](),
  });

function SignUpPage() {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = useSession();
  // Set right before we navigate so the already-signed-in effect doesn't also fire.
  const navigatingRef = useRef(false);
  const [error, setError] = useState('');

  const [redirectParam, setRedirectParam] = useState<string | null>(null);
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRedirectParam(params.get('redirect'));
    setCallbackUrl(params.get('callbackUrl'));
  }, []);

  // Already signed in (visited /sign-up directly, or a stale callbackUrl looped
  // back here) → go home. The auth pages never gate themselves, so this can't loop.
  useEffect(() => {
    if (sessionPending || navigatingRef.current) return;
    if (session?.user) {
      navigatingRef.current = true;
      router.push('/');
    }
  }, [sessionPending, session?.user, router]);

  // Allow only same-site relative paths, and never an auth page (would loop).
  const safeCallbackUrl =
    callbackUrl &&
    callbackUrl.startsWith('/') &&
    !callbackUrl.startsWith('//') &&
    !/^\/(sign-in|sign-up|verify-email)(\/|\?|$)/.test(callbackUrl)
      ? callbackUrl
      : null;

  const afterLoginUrl = redirectParam
    ? `/auth-callback?redirect=${encodeURIComponent(redirectParam)}`
    : safeCallbackUrl || '/learn';

  // Carry callbackUrl/redirect across to sign-in so the destination survives the switch.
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
  const inviteCodeRequired = configs.invite_code_required === 'true';

  const form = useForm({
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      inviteCode: '',
    },
    validators: { onSubmit: signUpSchema },
    onSubmit: async ({ value }) => {
      setError('');
      const trimmedInvite = value.inviteCode.trim();
      if (inviteCodeRequired && !trimmedInvite) {
        setError(m['common.sign.invite_code_required']());
        return;
      }
      try {
        // Pre-validate invite code so we don't create an unredeemable account.
        if (inviteCodeRequired) {
          try {
            await apiPost('/api/invite-codes/validate', {
              code: trimmedInvite,
            });
          } catch (err) {
            setError(
              (err instanceof Error && err.message) ||
                m['common.sign.invite_code_invalid']()
            );
            return;
          }
        }

        const result = await signUp.email({
          name: value.name,
          email: value.email,
          password: value.password,
        });
        if (result.error) {
          setError(result.error.message || 'Sign up failed');
          return;
        }

        // Try to redeem when feature is enabled.
        // - Without email verification: we have a session immediately, redeem now.
        // - With email verification: redeem after sign-in; we still attempt now in
        //   case autoSignIn is on, and silently swallow the unauthorized failure.
        if (inviteCodeRequired && trimmedInvite) {
          try {
            await apiPost('/api/invite-codes/redeem', { code: trimmedInvite });
          } catch {}
        }

        if (result.data?.token) {
          // Optional verification mode lets Better Auth create a real session
          // for the newly registered user; preserve that Cookie Session.
          navigatingRef.current = true;
          window.location.assign(localizeHref(afterLoginUrl));
        } else {
          const verifyPath = `/verify-email?sent=1&email=${encodeURIComponent(
            value.email
          )}&callbackUrl=${encodeURIComponent(afterLoginUrl)}`;
          void authClient.sendVerificationEmail({
            email: value.email,
            callbackURL: localizeHref(afterLoginUrl),
          });
          router.push(verifyPath);
        }
      } catch (err) {
        setError((err instanceof Error && err.message) || 'Sign up failed');
      }
    },
  });

  return (
    <AuthShell>
      <AuthCard>
        <AuthBrand appName={configs.app_name || envConfigs.app_name} />
        <div className="mee-auth-badge-wrap">
          <AuthBadge>{m['common.sign.sign_up_description']()}</AuthBadge>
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

              <form.Field name="name">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['common.sign.name_title']()}
                    type="text"
                    required
                    placeholder={m['common.sign.name_placeholder']()}
                  />
                )}
              </form.Field>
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
                {(field) => (
                  <TextField
                    field={field}
                    label={m['common.sign.password_title']()}
                    type="password"
                    required
                    placeholder={m['common.sign.password_placeholder']()}
                  />
                )}
              </form.Field>
              <form.Field name="confirmPassword">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['common.sign.confirm_password_title']()}
                    type="password"
                    required
                    placeholder={m[
                      'common.sign.confirm_password_placeholder'
                    ]()}
                  />
                )}
              </form.Field>
              {inviteCodeRequired && (
                <form.Field name="inviteCode">
                  {(field) => (
                    <TextField
                      field={field}
                      label={m['common.sign.invite_code_title']()}
                      type="text"
                      required
                      placeholder={m['common.sign.invite_code_placeholder']()}
                    />
                  )}
                </form.Field>
              )}
              <Field>
                <form.Subscribe selector={(s) => s.isSubmitting}>
                  {(isSubmitting) => (
                    <AuthSubmitButton disabled={isSubmitting}>
                      {m['common.sign.sign_up_title']()}
                    </AuthSubmitButton>
                  )}
                </form.Subscribe>
                <FieldDescription className="text-center">
                  {m['common.sign.already_have_account']()}{' '}
                  <Link
                    href={`/sign-in${switchQuery}`}
                    className="underline underline-offset-4"
                  >
                    {m['common.sign.sign_in_title']()}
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

export const Route = createFileRoute('/(auth)/sign-up')({
  component: SignUpPage,
});
