export const MAX_ACCESS_DAYS = 36_500;

export function isValidAccessDays(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) > 0 &&
    (value as number) <= MAX_ACCESS_DAYS
  );
}
