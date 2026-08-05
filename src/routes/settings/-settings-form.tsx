import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LoaderCircle, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiPatch, apiPost } from '@/lib/api-client';
import type { LearnerProfile } from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';

const profileSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
const emailSchema = z.object({
  newEmail: z.string().email(),
  currentPassword: z.string().min(1),
});

const inputClass =
  'mt-2 w-full border border-white/12 bg-[#0c0913] px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/25 focus:border-[#a7a9ff] disabled:opacity-50';

function fieldError(field: {
  state: { meta: { isTouched: boolean; errors: unknown[] } };
}) {
  const error = field.state.meta.isTouched ? field.state.meta.errors[0] : null;
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && 'message' in error)
    return String(error.message);
  return '';
}

export function SettingsForm({ profile }: { profile: LearnerProfile }) {
  const queryClient = useQueryClient();
  const [emailPending, setEmailPending] = useState(false);

  const saveMutation = useMutation({
    mutationFn: (values: { name: string }) =>
      apiPatch<LearnerProfile>('/api/me/profile', values),
    onSuccess: () => {
      toast.success(m['settings.profile.saved']());
      queryClient.invalidateQueries({ queryKey: ['me-profile'] });
    },
    onError: (error: Error) =>
      toast.error(error.message || m['settings.profile.save_failed']()),
  });
  const emailMutation = useMutation({
    mutationFn: (values: { newEmail: string; currentPassword: string }) =>
      apiPost<{ status: 'pending' }>('/api/me/email-change', values),
    onSuccess: () => setEmailPending(true),
  });

  const profileForm = useForm({
    defaultValues: { name: profile.name },
    validators: { onSubmit: profileSchema },
    onSubmit: async ({ value }) => {
      await saveMutation
        .mutateAsync({ name: value.name.trim() })
        .catch(() => {});
    },
  });
  const emailForm = useForm({
    defaultValues: { newEmail: '', currentPassword: '' },
    validators: { onSubmit: emailSchema },
    onSubmit: async ({ value }) => {
      setEmailPending(false);
      const result = await emailMutation.mutateAsync(value).catch(() => null);
      if (result) {
        emailForm.setFieldValue('currentPassword', '');
      }
    },
  });

  return (
    <div className="mt-7 space-y-4">
      <header>
        <h1 className="text-2xl font-semibold text-white sm:text-3xl">
          {m['settings.profile.title']()}
        </h1>
        <p className="mt-2 text-sm leading-6 text-white/50">
          {m['settings.profile.description']()}
        </p>
      </header>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          profileForm.handleSubmit();
        }}
      >
        <section className="border border-white/10 bg-white/[0.03] p-5 sm:p-6">
          <h2 className="text-base font-semibold text-white">
            {m['settings.profile.profile']()}
          </h2>

          <div className="mt-5 flex items-center gap-4">
            {profile.image ? (
              <img
                src={profile.image}
                alt=""
                className="size-14 rounded-full border border-white/12 object-cover"
              />
            ) : (
              <span className="grid size-14 place-items-center rounded-full border border-white/12 bg-white/8 text-lg font-semibold text-white">
                {profile.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">
                {m['settings.profile.avatar']()}
              </p>
              <p className="mt-1 text-xs text-white/40">头像当前仅供查看</p>
            </div>
          </div>

          <div className="mt-5 space-y-5">
            <profileForm.Field name="name">
              {(field) => {
                const errorText = fieldError(field);
                return (
                  <label className="block text-sm font-medium text-white">
                    {m['settings.profile.name']()}
                    <input
                      name={field.name}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      required
                      aria-invalid={Boolean(errorText)}
                      className={inputClass}
                    />
                    {errorText ? (
                      <span className="mt-1 block text-xs text-[#ffabb6]">
                        {errorText}
                      </span>
                    ) : null}
                  </label>
                );
              }}
            </profileForm.Field>

            <div>
              <label className="block text-sm font-medium text-white">
                {m['settings.profile.email']()}
                <input
                  value={profile.email}
                  readOnly
                  disabled
                  className={inputClass}
                />
              </label>
              <p
                className={`mt-1.5 text-xs ${
                  profile.emailVerified ? 'text-[#58cba4]' : 'text-[#f8b84e]'
                }`}
              >
                {profile.emailVerified ? '邮箱已验证' : '邮箱尚未验证'}
              </p>
            </div>
          </div>

          <div className="mt-6">
            <profileForm.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <button
                  type="submit"
                  disabled={isSubmitting || saveMutation.isPending}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-[#09060e] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isSubmitting || saveMutation.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : null}
                  {isSubmitting || saveMutation.isPending
                    ? m['settings.profile.saving']()
                    : m['settings.profile.save']()}
                </button>
              )}
            </profileForm.Subscribe>
          </div>
        </section>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          emailForm.handleSubmit();
        }}
      >
        <section className="border border-white/10 bg-white/[0.03] p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Mail aria-hidden="true" className="size-4 text-[#a7a9ff]" />
            更换登录邮箱
          </h2>
          <p className="mt-2 text-sm leading-6 text-white/50">
            系统会向新邮箱发送验证链接。验证完成前，当前邮箱仍是登录账号。
          </p>

          <div className="mt-5 space-y-5">
            <emailForm.Field name="newEmail">
              {(field) => {
                const errorText = fieldError(field);
                return (
                  <label className="block text-sm font-medium text-white">
                    新邮箱
                    <input
                      type="email"
                      name={field.name}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      required
                      aria-invalid={Boolean(errorText)}
                      className={inputClass}
                      placeholder="name@example.com"
                    />
                    {errorText ? (
                      <span className="mt-1 block text-xs text-[#ffabb6]">
                        {errorText}
                      </span>
                    ) : null}
                  </label>
                );
              }}
            </emailForm.Field>
            <emailForm.Field name="currentPassword">
              {(field) => {
                const errorText = fieldError(field);
                return (
                  <label className="block text-sm font-medium text-white">
                    当前密码
                    <input
                      type="password"
                      name={field.name}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      required
                      autoComplete="current-password"
                      aria-invalid={Boolean(errorText)}
                      className={inputClass}
                    />
                    {errorText ? (
                      <span className="mt-1 block text-xs text-[#ffabb6]">
                        {errorText}
                      </span>
                    ) : null}
                  </label>
                );
              }}
            </emailForm.Field>

            {emailPending ? (
              <div
                role="status"
                className="flex gap-2 border border-[#1a976f]/30 bg-[#1a976f]/8 p-4 text-sm text-white/70"
              >
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-[#58cba4]"
                />
                <span>如果该邮箱可用，验证邮件已发送。链接 1 小时内有效。</span>
              </div>
            ) : null}
            {emailMutation.isError ? (
              <p role="alert" className="text-sm break-words text-[#ffabb6]">
                {emailMutation.error.message}
              </p>
            ) : null}
          </div>

          <div className="mt-6">
            <emailForm.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <button
                  type="submit"
                  disabled={isSubmitting || emailMutation.isPending}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-white/14 px-4 text-sm font-semibold text-white hover:bg-white/7 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isSubmitting || emailMutation.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : null}
                  发送验证邮件
                </button>
              )}
            </emailForm.Subscribe>
          </div>
        </section>
      </form>
    </div>
  );
}
