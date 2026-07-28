import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const IMAGE_NAMES = ['app', 'worker', 'tools', 'ops'];
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function required(value, name) {
  if (!value?.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

function digestFromFile(value, name) {
  const trimmed = value.trim();
  const match = trimmed.match(/(sha256:[0-9a-f]{64})$/);
  const digest = match?.[1] || trimmed;
  if (!DIGEST_PATTERN.test(digest)) {
    throw new Error(`${name} must contain an OCI sha256 digest`);
  }
  return digest;
}

export async function buildReleaseManifest(options = {}) {
  const gitSha = required(options.gitSha, 'git sha');
  if (!SHA_PATTERN.test(gitSha)) {
    throw new Error(
      'git sha must be exactly 40 lowercase hexadecimal characters'
    );
  }

  const imagePrefix = required(options.imagePrefix, 'image prefix').replace(
    /\/$/,
    ''
  );
  const inputDir = resolve(options.inputDir || '.');
  const output = resolve(options.output || 'release-manifest.json');
  const images = {};

  for (const name of IMAGE_NAMES) {
    const digest = digestFromFile(
      await readFile(`${inputDir}/${name}.digest`, 'utf8'),
      `${name}.digest`
    );
    const repository = `${imagePrefix}-${name}`;
    images[name] = {
      repository,
      digest,
      ref: `${repository}@${digest}`,
    };
  }

  const manifest = {
    schemaVersion: 1,
    gitSha,
    platform: 'linux/amd64',
    generatedAt: new Date().toISOString(),
    images,
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`, {
    mode: 0o644,
  });
  return manifest;
}

if (process.argv[1]?.endsWith('/build-release-manifest.mjs')) {
  buildReleaseManifest({
    gitSha: argument('--sha', process.env.GITHUB_SHA),
    imagePrefix: argument('--image-prefix', process.env.IMAGE_PREFIX),
    inputDir: argument('--input-dir', process.env.DIGEST_DIR || '.'),
    output: argument(
      '--output',
      process.env.RELEASE_MANIFEST || 'release-manifest.json'
    ),
  }).catch((error) => {
    console.error(
      error instanceof Error ? error.message : 'release manifest failed'
    );
    process.exitCode = 1;
  });
}
