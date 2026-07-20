export function parseHiddenColumnIds(
  raw: string | null,
  columnIds: readonly string[]
): string[] {
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const knownIds = new Set(columnIds);
  const hiddenIds = [...new Set(parsed)].filter(
    (id): id is string => typeof id === 'string' && knownIds.has(id)
  );

  // Keep one column visible even when a stale preference hid every column.
  if (columnIds.length > 0 && hiddenIds.length === columnIds.length) {
    return hiddenIds.filter((id) => id !== columnIds[0]);
  }
  return hiddenIds;
}

export function serializeHiddenColumnIds(ids: readonly string[]): string {
  return JSON.stringify([...new Set(ids)].sort());
}
