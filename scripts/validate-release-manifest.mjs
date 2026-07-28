import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const IMAGE_NAMES = ['app', 'worker', 'tools', 'ops'];
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function required(value, name) {
  if (!value?.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function parseManifest(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('release manifest is not valid JSON');
  }
}

export async function validateReleaseManifest({
  filePath,
  expectedSha,
  expectedImagePrefix,
  output,
} = {}) {
  const manifestPath = resolve(required(filePath, 'release manifest'));
  const gitSha = required(expectedSha, 'git sha');
  const imagePrefix = required(expectedImagePrefix, 'image prefix').replace(
    /\/$/,
    ''
  );
  if (!SHA_PATTERN.test(gitSha)) {
    throw new Error(
      'git sha must be exactly 40 lowercase hexadecimal characters'
    );
  }
  if (!/^ghcr\.io\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(imagePrefix)) {
    throw new Error('image prefix must point to a GHCR repository prefix');
  }

  const manifest = parseManifest(await readFile(manifestPath, 'utf8'));
  if (manifest?.schemaVersion !== 1) {
    throw new Error('release manifest schemaVersion must be 1');
  }
  if (manifest.gitSha !== gitSha) {
    throw new Error('release manifest gitSha does not match requested release');
  }
  if (manifest.platform !== 'linux/amd64') {
    throw new Error('release manifest platform must be linux/amd64');
  }

  const values = [`RELEASE_SHA=${gitSha}`];
  for (const name of IMAGE_NAMES) {
    const image = manifest.images?.[name];
    const repository = `${imagePrefix}-${name}`;
    if (!image || image.repository !== repository) {
      throw new Error(`${name} image repository does not match image prefix`);
    }
    if (!DIGEST_PATTERN.test(image.digest)) {
      throw new Error(`${name} image digest is invalid`);
    }
    const ref = `${repository}@${image.digest}`;
    if (image.ref !== ref) {
      throw new Error(`${name} image ref is not digest-pinned consistently`);
    }
    values.push(`${name.toUpperCase()}_IMAGE=${ref}`);
  }

  const envText = `${values.join('\n')}\n`;
  if (output) {
    const outputPath = resolve(output);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, envText, { mode: 0o600 });
  }
  return envText;
}

if (process.argv[1]?.endsWith('/validate-release-manifest.mjs')) {
  validateReleaseManifest({
    filePath: argument('--manifest', process.env.RELEASE_MANIFEST),
    expectedSha: argument('--sha', process.env.RELEASE_SHA),
    expectedImagePrefix: argument('--image-prefix', process.env.IMAGE_PREFIX),
    output: argument('--output', process.env.RELEASE_ENV_OUTPUT),
  })
    .then((envText) => {
      if (!process.env.RELEASE_ENV_OUTPUT) process.stdout.write(envText);
    })
    .catch((error) => {
      console.error(
        error instanceof Error ? error.message : 'release manifest invalid'
      );
      process.exitCode = 1;
    });
}
