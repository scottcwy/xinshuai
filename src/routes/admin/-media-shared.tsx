import { ApiError } from '@/lib/api-client';
import {
  AdminConflictState,
  AdminErrorState,
} from '@/components/admin/admin-state';

export function MediaWriteFeedback({
  error,
  title,
  onRetry,
  onReload,
  retrying,
}: {
  error: unknown;
  title: string;
  onRetry: () => void;
  onReload: () => void;
  retrying: boolean;
}) {
  if (error instanceof ApiError && error.isConflict) {
    return (
      <AdminConflictState
        compact
        message={error.message}
        onReload={onReload}
        retrying={retrying}
      />
    );
  }

  return (
    <AdminErrorState
      compact
      error={error}
      onRetry={onRetry}
      retrying={retrying}
      title={title}
    />
  );
}
