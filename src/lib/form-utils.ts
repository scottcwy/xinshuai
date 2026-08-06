export function changedFields<T extends Record<string, unknown>>(
  before: T,
  after: T
): Partial<T> {
  const changes: Partial<T> = {};

  for (const key of Object.keys(after) as Array<keyof T>) {
    if (!Object.is(before[key], after[key])) {
      changes[key] = after[key];
    }
  }

  return changes;
}

export function sameStringSet(
  left: readonly string[],
  right: readonly string[]
) {
  const leftSorted = [...new Set(left)].sort();
  const rightSorted = [...new Set(right)].sort();
  return (
    leftSorted.length === rightSorted.length &&
    leftSorted.every((value, index) => value === rightSorted[index])
  );
}
