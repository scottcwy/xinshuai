import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import { requestPasswordReset } from '@/core/auth/client';
import { Link } from '@/core/i18n/navigation';
import { envConfigs } from '@/config';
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

const forgotSchema = z.object({
  email: z.string().email(m['common.sign.email_placeholder']()),
});

function ForgotPasswordPage() {
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [sentEmail, setSentEmail] = useState('');

  const configQuery = usePublicConfig();
  const configs = configQuery.data ?? {};

  const configsLoaded = configQuery.isSuccess;
  const passwordResetEnabled = configs.password_reset_enabled === 'true';

  const form = useForm({
    defaultValues: { email: '' },
    validators: { onSubmit: forgotSchema },
    onSubmit: async ({ value }) => {
      setError('');
      try {
        const origin = window.location.origin;
        const redirectTo = `${origin}${localizeHref('/reset-password')}`;
        const result = await requestPasswordReset({
          email: value.email,
          redirectTo,
        });
        if (result.error) {
          setError(result.error.message || 'Request failed');
        } else {
          setSentEmail(value.email);
          setSent(true);
        }
      } catch (err) {
        setError((err instanceof Error && err.message) || 'Request failed');
      }
    },
  });

  return (
    <AuthShell>
      <AuthCard>
        <AuthBrand appName={configs.app_name || envConfigs.app_name} />
        <div className="mee-auth-badge-wrap">
          <AuthBadge>
            {sent
              ? m['common.sign.reset_link_sent_title']()
              : m['common.sign.forgot_password_title']()}
          </AuthBadge>
        </div>
        {!sent && (
          <p className="mee-auth-description">
            {m['common.sign.forgot_password_description']()}
          </p>
        )}
        {configsLoaded && !passwordResetEnabled ? (
          <FieldGroup>
            <div className="mee-auth-info">
              <p>{m['common.sign.password_reset_unavailable_title']()}</p>
              <p>{m['common.sign.password_reset_unavailable_description']()}</p>
            </div>
            <Field>
              <Link
                href="/sign-in"
                className="text-center text-sm underline underline-offset-4"
              >
                {m['common.sign.back_to_sign_in']()}
              </Link>
            </Field>
          </FieldGroup>
        ) : sent ? (
          <FieldGroup>
            <p className="mee-auth-description">
              {m['common.sign.reset_link_sent_description']({
                email: sentEmail,
              })}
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
              <Field>
                <form.Subscribe selector={(s) => s.isSubmitting}>
                  {(isSubmitting) => (
                    <AuthSubmitButton disabled={isSubmitting}>
                      {m['common.sign.send_reset_link']()}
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

export const Route = createFileRoute('/(auth)/forgot-password')({
  component: ForgotPasswordPage,
});
