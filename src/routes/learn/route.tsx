import { createFileRoute, Outlet } from '@tanstack/react-router';

import { LearnerShell } from '@/components/learner/learner-shell';

export const Route = createFileRoute('/learn')({
  component: LearnerLayout,
});

function LearnerLayout() {
  return (
    <LearnerShell>
      <Outlet />
    </LearnerShell>
  );
}
