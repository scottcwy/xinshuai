import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { apiGet } from '@/lib/api-client';
import type { LearnerProfile } from '@/lib/learner-academy';
import {
  LearnerLoading,
  LearnerQueryError,
} from '@/components/learner/query-state';

import { SettingsForm } from './-settings-form';

function SettingsPage() {
  const profileQuery = useQuery({
    queryKey: ['me-profile'],
    queryFn: () => apiGet<LearnerProfile>('/api/me/profile'),
    retry: false,
  });

  if (profileQuery.isPending) {
    return (
      <div className="mt-7">
        <LearnerLoading label="正在加载个人资料" />
      </div>
    );
  }
  if (profileQuery.isError) {
    return (
      <div className="mt-7">
        <LearnerQueryError
          error={profileQuery.error}
          onRetry={() => profileQuery.refetch()}
        />
      </div>
    );
  }

  return <SettingsForm profile={profileQuery.data} />;
}

export const Route = createFileRoute('/settings/profile')({
  component: SettingsPage,
});
