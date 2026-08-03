export type S3ObjectUrlOptions = {
  endpoint: string;
  bucket: string;
  key: string;
};

function isTencentCosEndpoint(endpoint: URL) {
  return endpoint.hostname.endsWith('.myqcloud.com');
}

export function buildS3ObjectUrl(options: S3ObjectUrlOptions) {
  const endpoint = new URL(options.endpoint);
  const basePath = endpoint.pathname.replace(/\/$/, '');
  const keyPath = options.key
    .split('/')
    .map((segment) => encodeURIComponent(segment));

  if (isTencentCosEndpoint(endpoint)) {
    endpoint.hostname = `${options.bucket}.${endpoint.hostname}`;
    endpoint.pathname = [basePath, ...keyPath].filter(Boolean).join('/');
  } else {
    endpoint.pathname = [
      basePath,
      encodeURIComponent(options.bucket),
      ...keyPath,
    ]
      .filter(Boolean)
      .join('/');
  }

  return endpoint.toString();
}
