import { useEffect, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import { resetPassword } from '@/core/auth/client';
import { Link, useRouter } from '@/core/i18n/navigation';
import { envConfigs } from '@/config';
import { m } from '@/paraglide/messages.js';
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

const resetSchema = z
  .object({
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: m['common.sign.password_mismatch'](),
  });

function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [tokenChecked, setTokenChecked] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('token');
    const linkError = params.get('error');
    setToken(linkError ? null : tokenParam);
    setTokenChecked(true);
  }, []);

  const form = useForm({
    defaultValues: { password: '', confirmPassword: '' },
    validators: { onSubmit: resetSchema },
    onSubmit: async ({ value }) => {
      setError('');
      if (!token) {
        setError(m['common.sign.reset_password_missing_token']());
        return;
      }
      try {
        const result = await resetPassword({
          newPassword: value.password,
          token,
        });
        if (result.error) {
          setError(result.error.message || 'Reset failed');
        } else {
          setSuccess(true);
          setTimeout(() => router.push('/sign-in'), 1500);
        }
      } catch (err) {
        setError((err instanceof Error && err.message) || 'Reset failed');
      }
    },
  });

  return (
    <AuthShell>
      <AuthCard>
        <AuthBrand appName={envConfigs.app_name} />
        <div className="mee-auth-badge-wrap">
          <AuthBadge>{m['common.sign.reset_password_title']()}</AuthBadge>
        </div>
        {!success && tokenChecked && token && (
          <p className="mee-auth-description">
            {m['common.sign.reset_password_description']()}
          </p>
        )}
        {!tokenChecked ? null : !token ? (
          <FieldGroup>
            <AuthError>
              {m['common.sign.reset_password_invalid_token']()}
            </AuthError>
            <Field>
              <Link
                href="/forgot-password"
                className="text-center text-sm underline underline-offset-4"
              >
                {m['common.sign.forgot_password_title']()}
              </Link>
            </Field>
          </FieldGroup>
        ) : success ? (
          <FieldGroup>
            <p className="mee-auth-description">
              {m['common.sign.reset_password_success']()}
            </p>
            <Field>
              <Link
                href="/sign-in"
                className="text-center text-sm underline underline-offset-4"
              >
                {m['common.sign.back_to_sign_in']()}
              </Link>
            </Field>
          </FieldGroup>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              form.handleSubmit();
            }}
          >
            <FieldGroup>
              {error && <AuthError>{error}</AuthError>}
              <form.Field name="password">
                {(field) => (
                  <TextField
                    field={field}
                    label={m['common.sign.new_password_title']()}
                    type="password"
                    required
                    placeholder={m['common.sign.new_password_placeholder']()}
                    description={m['common.sign.password_min_length_hint']()}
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
                      'common.sign.confirm_new_password_placeholder'
                    ]()}
                  />
                )}
              </form.Field>
              <Field>
                <form.Subscribe selector={(s) => s.isSubmitting}>
                  {(isSubmitting) => (
                    <AuthSubmitButton disabled={isSubmitting}>
                      {m['common.sign.reset_password_submit']()}
                    </AuthSubmitButton>
                  )}
                </form.Subscribe>
                <FieldDescription className="text-center">
                  <Link
                    href="/sign-in"
                    className="underline underline-offset-4"
                  >
                    {m['common.sign.back_to_sign_in']()}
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

export const Route = createFileRoute('/(auth)/reset-password')({
  component: ResetPasswordPage,
});
