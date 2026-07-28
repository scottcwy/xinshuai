function required(value, name) {
  if (!value?.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

export function buildS3ApiArgs(
  operation,
  { bucket, key, prefix, endpoint, continuationToken } = {}
) {
  const args = [
    's3api',
    required(operation, 'S3 API operation'),
    '--bucket',
    required(bucket, 'S3 bucket'),
  ];

  if (key) args.push('--key', key);
  if (prefix) args.push('--prefix', prefix);
  args.push('--endpoint-url', required(endpoint, 'S3 endpoint'));

  if (operation === 'list-objects-v2') {
    args.push('--output', 'json');
    if (continuationToken) {
      args.push('--continuation-token', continuationToken);
    }
  }

  return args;
}
