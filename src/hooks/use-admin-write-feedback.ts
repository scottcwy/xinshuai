import { useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';

import { ApiError } from '@/lib/api-client';

/**
 * Structural view of a useMutation result for retryWrite. Method syntax keeps
 * mutations with different concrete variables types assignable.
 */
export interface RetryableWriteMutation {
  error: Error | null;
  variables: unknown;
  mutate(variables: unknown): void;
}

/**
 * Shared write-error feedback state for admin CRUD pages: conflict (409)
 * detection, error retention for retry, and the query refresh that follows
 * a conflict reload or a successful mutation.
 */
export function useAdminWriteFeedback(options: {
  /** Query keys refetched when the user reloads after a version conflict. */
  reloadKeys: QueryKey[];
  /** Query keys invalidated after a successful write. */
  invalidateKeys: QueryKey[];
  /** Extra cleanup before the conflict reload refetch (e.g. mutation resets). */
  onReloadAfterConflict?: () => void;
}) {
  const queryClient = useQueryClient();
  const [writeConflict, setWriteConflict] = useState<ApiError | null>(null);
  const [writeError, setWriteError] = useState<Error | null>(null);

  function handleWriteError(error: Error) {
    if (error instanceof ApiError && error.isConflict) {
      setWriteConflict(error);
      setWriteError(null);
      return;
    }
    setWriteError(error);
  }

  function clearWriteFeedback() {
    setWriteConflict(null);
    setWriteError(null);
  }

  function reloadAfterWriteConflict() {
    setWriteConflict(null);
    options.onReloadAfterConflict?.();
    for (const queryKey of options.reloadKeys) {
      void queryClient.refetchQueries({ queryKey });
    }
  }

  function invalidateAfterMutation() {
    for (const queryKey of options.invalidateKeys) {
      queryClient.invalidateQueries({ queryKey });
    }
  }

  /** Re-run the mutation whose error is the currently displayed writeError. */
  function retryWrite(mutations: readonly RetryableWriteMutation[]) {
    const lastError = writeError;
    for (const mutation of mutations) {
      if (mutation.error === lastError && mutation.variables) {
        mutation.mutate(mutation.variables);
        return;
      }
    }
  }

  return {
    writeConflict,
    writeError,
    handleWriteError,
    clearWriteFeedback,
    reloadAfterWriteConflict,
    invalidateAfterMutation,
    retryWrite,
  };
}
