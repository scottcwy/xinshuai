function normalizePath(pathname: string) {
  const normalized = pathname.replace(/\/+$/, '');
  return normalized || '/';
}

/**
 * Match an explicitly registered admin route. Dynamic segments use the
 * `:param` notation and match exactly one non-empty path segment.
 */
export function matchesAdminRoutePattern(pattern: string, pathname: string) {
  const patternSegments = normalizePath(pattern).split('/').filter(Boolean);
  const pathSegments = normalizePath(pathname).split('/').filter(Boolean);

  if (patternSegments.length !== pathSegments.length) return false;

  return patternSegments.every(
    (segment, index) =>
      segment.startsWith(':') || segment === pathSegments[index]
  );
}
