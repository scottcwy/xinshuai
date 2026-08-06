export function createdAssignmentIdFromResponse(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = (value as Record<string, unknown>).id;
  if (typeof id !== 'string') return null;
  const normalizedId = id.trim();
  return normalizedId || null;
}

export function createdAssignmentVersionIdFromResponse(
  value: unknown
): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = (value as Record<string, unknown>).currentVersionId;
  if (typeof id !== 'string') return null;
  const normalizedId = id.trim();
  return normalizedId || null;
}
