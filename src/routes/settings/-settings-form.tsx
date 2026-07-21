import { useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LoaderCircle, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiPatch, apiPost } from '@/lib/api-client';
import type { LearnerProfile } from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';
import { TextField } from '@/components/form-field';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const profileSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
const emailSchema = z.object({
  newEmail: z.string().email(),
  currentPassword: z.string().min(1),
});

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
      await emailMutation.mutateAsync(value).catch(() => {});
    },
  });

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">{m['settings.profile.title']()}</h1>
        <p className="text-muted-foreground">
          {m['settings.profile.description']()}
        </p>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          profileForm.handleSubmit();
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>{m['settings.profile.profile']()}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6 pb-2">
            <div className="flex items-center gap-4">
              <Avatar className="size-14">
                <AvatarImage src={profile.image || undefined} alt="" />
                <AvatarFallback>
                  {profile.name.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <Label>{m['settings.profile.avatar']()}</Label>
                <p className="text-muted-foreground mt-1 text-sm">
                  头像当前仅供查看
                </p>
              </div>
            </div>
            <profileForm.Field name="name">
              {(field) => (
                <TextField
                  field={field}
                  label={m['settings.profile.name']()}
                  required
                />
              )}
            </profileForm.Field>
            <div className="space-y-2">
              <Label htmlFor="profile-email">
                {m['settings.profile.email']()}
              </Label>
              <Input
                id="profile-email"
                value={profile.email}
                readOnly
                aria-describedby="profile-email-status"
              />
              <p
                id="profile-email-status"
                className="text-muted-foreground text-xs"
              >
                {profile.emailVerified ? '邮箱已验证' : '邮箱尚未验证'}
              </p>
            </div>
          </CardContent>
          <CardFooter>
            <profileForm.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button
                  type="submit"
                  disabled={isSubmitting || saveMutation.isPending}
                >
                  {isSubmitting || saveMutation.isPending
                    ? m['settings.profile.saving']()
                    : m['settings.profile.save']()}
                </Button>
              )}
            </profileForm.Subscribe>
          </CardFooter>
        </Card>
      </form>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          emailForm.handleSubmit();
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="size-4" />
              更换登录邮箱
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 pb-2">
            <p className="text-muted-foreground text-sm leading-6">
              系统会向新邮箱发送验证链接。验证完成前，当前邮箱仍是登录账号。
            </p>
            <emailForm.Field name="newEmail">
              {(field) => (
                <TextField field={field} label="新邮箱" type="email" required />
              )}
            </emailForm.Field>
            <emailForm.Field name="currentPassword">
              {(field) => (
                <TextField
                  field={field}
                  label="当前密码"
                  type="password"
                  required
                />
              )}
            </emailForm.Field>
            {emailPending ? (
              <div
                role="status"
                className="flex gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/8 p-3 text-sm text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                <span>如果该邮箱可用，验证邮件已发送。链接 1 小时内有效。</span>
              </div>
            ) : null}
            {emailMutation.isError ? (
              <p role="alert" className="text-destructive text-sm break-words">
                {emailMutation.error.message}
              </p>
            ) : null}
          </CardContent>
          <CardFooter>
            <emailForm.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button
                  type="submit"
                  variant="outline"
                  disabled={isSubmitting || emailMutation.isPending}
                >
                  {isSubmitting || emailMutation.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : null}
                  发送验证邮件
                </Button>
              )}
            </emailForm.Subscribe>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
