type DatabaseError = {
  cause?: unknown;
  code?: unknown;
  constraint?: unknown;
  message?: unknown;
};

type DatabaseErrorMarker = string | RegExp;

function databaseErrorChain(error: unknown) {
  const chain: DatabaseError[] = [];
  const seen = new Set<object>();
  let current = error;

  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const typed = current as DatabaseError;
    chain.push(typed);
    current = typed.cause;
  }

  return chain;
}

export function isDatabaseUniqueConflict(
  error: unknown,
  marker?: DatabaseErrorMarker | readonly DatabaseErrorMarker[]
) {
  const chain = databaseErrorChain(error);
  const isUniqueViolation = chain.some(
    (item) =>
      item.code === '23505' ||
      (typeof item.message === 'string' &&
        /unique|duplicate/i.test(item.message))
  );
  if (!isUniqueViolation) return false;
  if (!marker) return true;

  const markers = Array.isArray(marker) ? marker : [marker];

  return chain.some((item) =>
    markers.some((candidate) => {
      if (typeof candidate === 'string') {
        return (
          item.constraint === candidate ||
          (typeof item.message === 'string' && item.message.includes(candidate))
        );
      }

      return typeof item.message === 'string' && candidate.test(item.message);
    })
  );
}
