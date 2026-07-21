const PLAYBACK_MANIFEST_PATHS = [
  /^\/api\/me\/playback\/[^/]+\/manifest\.m3u8$/,
  /^\/api\/admin\/media-playback\/[^/]+\/manifest\.m3u8$/,
  /^\/api\/public\/portfolio-playback\/[^/]+\/manifest\.m3u8$/,
] as const;

export function normalizeRequestPathForLog(requestUrl: string) {
  let pathname: string;
  try {
    pathname = new URL(requestUrl).pathname;
  } catch {
    return '[INVALID_URL]';
  }

  for (const pattern of PLAYBACK_MANIFEST_PATHS) {
    if (pattern.test(pathname)) {
      return pathname.replace(
        /\/[^/]+\/manifest\.m3u8$/,
        '/[REDACTED]/manifest.m3u8'
      );
    }
  }
  return pathname;
}

export function writeRequestAccessLog(request: Request) {
  console.info(
    JSON.stringify({
      event: 'http.request',
      method: request.method,
      path: normalizeRequestPathForLog(request.url),
    })
  );
}
