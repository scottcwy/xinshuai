import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { apiGet } from '@/lib/api-client';
import type { LearnerProfile } from '@/lib/learner-academy';
import { m } from '@/paraglide/messages.js';

import { SettingsForm } from './-settings-form';

function SettingsPage() {
  const profileQuery = useQuery({
    queryKey: ['me-profile'],
    queryFn: () => apiGet<LearnerProfile>('/api/me/profile'),
    retry: false,
  });

  if (profileQuery.isPending) {
    return (
      <div role="status" className="text-muted-foreground p-6">
        {m['settings.profile.loading']()}
      </div>
    );
  }
  if (profileQuery.isError) {
    return (
      <div role="alert" className="p-6">
        <h1 className="text-xl font-semibold">
          {m['settings.profile.title']()}
        </h1>
        <p className="text-destructive mt-3 text-sm break-words">
          {profileQuery.error.message}
        </p>
        <button
          type="button"
          className="mt-4 rounded-md border px-4 py-2 text-sm"
          onClick={() => profileQuery.refetch()}
        >
          重试
        </button>
      </div>
    );
  }

  return <SettingsForm profile={profileQuery.data} />;
}

export const Route = createFileRoute('/settings/profile')({
  component: SettingsPage,
});
