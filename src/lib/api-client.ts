// Typed client for the app's REST endpoints (src/routes/api/**).
// Unwraps the resp.ts envelope: { code: 0, message, data? }.

export type ApiErrorCode = string | number;

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
    public status = 0,
    public data?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Convenience: was the HTTP response a 401? */
  get isUnauthorized(): boolean {
    return this.status === 401 || this.code === 'UNAUTHORIZED';
  }

  /** Convenience: was the HTTP response a 403? */
  get isForbidden(): boolean {
    return this.status === 403 || this.code === 'FORBIDDEN';
  }

  /** Convenience: was the HTTP response a 409 (conflict)? */
  get isConflict(): boolean {
    return this.status === 409 || this.code === 'VERSION_CONFLICT';
  }
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PageParams {
  page: number;
  pageSize: number;
  search?: string;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: {
        ...(init?.body && !(init.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    throw new ApiError(
      'NETWORK_ERROR',
      error instanceof Error ? error.message : 'Request failed'
    );
  }
  const json = await res
    .json()
    .catch(() => ({ code: -1, message: res.statusText || 'Request failed' }));
  if (!res.ok || json.code !== 0) {
    throw new ApiError(
      json.code ?? `HTTP_${res.status}`,
      json.message || 'Request failed',
      res.status,
      json.data
    );
  }
  // respOk() omits data entirely — callers expecting void get undefined.
  return json.data as T;
}

export const apiGet = <T>(url: string, init?: RequestInit) =>
  request<T>(url, init);

export const apiPost = <T = void>(
  url: string,
  body?: unknown,
  options?: Omit<RequestInit, 'method' | 'body'>
) =>
  request<T>(url, {
    ...options,
    method: 'POST',
    body:
      body == null || body instanceof FormData ? body : JSON.stringify(body),
  });

export const apiPut = <T = void>(
  url: string,
  body?: unknown,
  options?: Omit<RequestInit, 'method' | 'body'>
) =>
  request<T>(url, {
    ...options,
    method: 'PUT',
    body: body instanceof FormData ? body : JSON.stringify(body),
  });

export const apiPatch = <T = void>(url: string, body?: unknown) =>
  request<T>(url, {
    method: 'PATCH',
    body: body instanceof FormData ? body : JSON.stringify(body),
  });

export const apiDelete = <T = void>(url: string, body?: unknown) =>
  request<T>(url, {
    method: 'DELETE',
    body: body == null ? undefined : JSON.stringify(body),
  });

function attachmentFilename(contentDisposition: string | null) {
  if (!contentDisposition) return undefined;

  const encoded = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }

  return contentDisposition.match(/filename="?([^";]+)"?/i)?.[1];
}

/** Download a non-envelope response such as a CSV export. */
export async function apiDownload(
  url: string,
  init?: RequestInit
): Promise<{ blob: Blob; filename?: string }> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: {
        ...(init?.body && !(init.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    throw new ApiError(
      'NETWORK_ERROR',
      error instanceof Error ? error.message : 'Request failed'
    );
  }

  if (!res.ok) {
    const json = await res
      .json()
      .catch(() => ({ code: -1, message: res.statusText || 'Request failed' }));
    throw new ApiError(
      json.code ?? `HTTP_${res.status}`,
      json.message || 'Request failed',
      res.status,
      json.data
    );
  }

  return {
    blob: await res.blob(),
    filename: attachmentFilename(res.headers.get('Content-Disposition')),
  };
}

// Query-string builder for paginated list endpoints.
export function pageQuery(base: string, p: PageParams) {
  const params = new URLSearchParams({
    page: String(p.page),
    pageSize: String(p.pageSize),
  });
  if (p.search) params.set('search', p.search);
  return `${base}?${params}`;
}

/** Read every page for a selector or other bounded client-side option list. */
export async function fetchAllPages<T>(
  fetchPage: (
    page: number,
    pageSize: number
  ) => Promise<Pick<PageResult<T>, 'items' | 'total'>>,
  pageSize: number
): Promise<Pick<PageResult<T>, 'items' | 'total'>> {
  const items: T[] = [];
  let page = 1;
  let total = 0;

  while (true) {
    const result = await fetchPage(page, pageSize);
    items.push(...result.items);
    total = result.total;

    if (result.items.length === 0 || items.length >= total) {
      return { items, total };
    }

    page += 1;
  }
}
