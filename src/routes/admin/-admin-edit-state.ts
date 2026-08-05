import type { QueryClient, QueryKey } from '@tanstack/react-query';

import type { PageResult } from '@/lib/api-client';

export class AdminDetailValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminDetailValidationError';
  }
}

export class AdminMutationResponseValidationError extends Error {
  constructor(cause: AdminDetailValidationError) {
    super(
      '操作可能已完成，但返回数据无法验证。请刷新后确认结果，勿重复提交。',
      {
        cause,
      }
    );
    this.name = 'AdminMutationResponseValidationError';
  }
}

export function isEditDetailReady(input: {
  editingId: string | null | undefined;
  detailId: string | null | undefined;
  error: unknown;
  validationBlockedId?: string | null;
}) {
  return Boolean(
    input.editingId &&
    input.editingId === input.detailId &&
    input.validationBlockedId !== input.editingId &&
    !(input.error instanceof AdminDetailValidationError)
  );
}

export function isEditFormReady(input: {
  detailReady: boolean;
  editingId: string | null | undefined;
  hydratedId: string | null;
}) {
  return Boolean(
    input.detailReady && input.editingId && input.hydratedId === input.editingId
  );
}

export function resolveDetailValidationBlock(input: {
  blockedId: string | null;
  detailId: string | null | undefined;
  editingId: string | null | undefined;
  error: unknown;
  isSuccess: boolean;
}) {
  if (input.editingId && input.error instanceof AdminDetailValidationError) {
    return input.editingId;
  }
  if (
    input.isSuccess &&
    input.editingId &&
    input.detailId === input.editingId
  ) {
    return null;
  }
  return input.blockedId;
}

export function parseAdminMutationResponse<T>(
  input: unknown,
  parse: (value: unknown) => T
): T {
  try {
    return parse(input);
  } catch (error) {
    if (error instanceof AdminDetailValidationError) {
      throw new AdminMutationResponseValidationError(error);
    }
    throw error;
  }
}

export function canRetryAdminMutation(error: unknown) {
  return !(error instanceof AdminMutationResponseValidationError);
}

export function shouldHydrateEditForm(input: {
  editingId: string | null | undefined;
  detailId: string | null | undefined;
  hydratedId: string | null;
  isDirty: boolean;
}) {
  if (!input.editingId || input.editingId !== input.detailId) return false;
  if (input.hydratedId !== input.editingId) return true;
  return !input.isDirty;
}

type IsActiveFilter = 'all' | 'active' | 'inactive';

function isActiveFilter(value: unknown): value is IsActiveFilter {
  return value === 'all' || value === 'active' || value === 'inactive';
}

export function reconcileActiveListCaches<
  T extends { id: string; isActive: boolean },
>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  updated: T,
  previousIsActive: boolean
) {
  const previousFilter = previousIsActive ? 'active' : 'inactive';
  const nextFilter = updated.isActive ? 'active' : 'inactive';

  for (const [cachedKey, page] of queryClient.getQueriesData<PageResult<T>>({
    queryKey,
  })) {
    const filter = cachedKey[cachedKey.length - 1];
    if (!page || !isActiveFilter(filter)) continue;

    let total = page.total;
    if (previousFilter !== nextFilter) {
      if (filter === previousFilter) total = Math.max(0, total - 1);
      if (filter === nextFilter) total += 1;
    }

    const items =
      filter === previousFilter && previousFilter !== nextFilter
        ? page.items.filter((item) => item.id !== updated.id)
        : page.items.map((item) => (item.id === updated.id ? updated : item));

    queryClient.setQueryData(cachedKey, { ...page, items, total });
  }
}
