#!/usr/bin/env node
/**
 * Release gate: a published image must not carry restorable sources.
 *
 * Scans the image filesystem (excluding third-party node_modules) for
 * TypeScript sources and for the source directories release images must never
 * ship. Exit code 1 on any hit so the publish path stops.
 *
 * Usage: node scripts/verify-image-no-source.mjs <image> [<image>...]
 */
import { execFileSync } from 'node:child_process';

const FORBIDDEN_DIRS = ['/app/src', '/app/tests', '/app/docs'];
const PLATFORM = process.env.IMAGE_PLATFORM || 'linux/amd64';

const probe = `
set -u
hits=0
for ext in ts tsx mts; do
  matches=$(find / -xdev -type f -name "*.$ext" -not -path "*/node_modules/*" 2>/dev/null || true)
  if [ -n "$matches" ]; then
    printf 'FILE %s\\n' $matches
    hits=$((hits + $(printf '%s\\n' $matches | wc -l)))
  fi
done
for dir in ${FORBIDDEN_DIRS.join(' ')}; do
  if [ -d "$dir" ]; then
    printf 'DIR %s\\n' "$dir"
    hits=$((hits + 1))
  fi
done
printf '__HITS__=%s\\n' "$hits"
`;

const images = process.argv.slice(2);
if (images.length === 0) {
  console.error(
    'usage: node scripts/verify-image-no-source.mjs <image> [<image>...]'
  );
  process.exit(2);
}

let failed = false;
for (const image of images) {
  let output;
  try {
    output = execFileSync(
      'docker',
      [
        'run',
        '--rm',
        '--platform',
        PLATFORM,
        '--entrypoint',
        'sh',
        image,
        '-c',
        probe,
      ],
      { encoding: 'utf8' }
    );
  } catch (error) {
    console.error(`❌ ${image}: probe failed — ${error.message}`);
    failed = true;
    continue;
  }

  const lines = output.split('\n').filter(Boolean);
  const hitsLine = lines.find((line) => line.startsWith('__HITS__='));
  const hits = hitsLine ? Number(hitsLine.split('=')[1]) : -1;
  const findings = lines.filter((line) => !line.startsWith('__HITS__='));

  if (hits === 0) {
    console.log(`✅ ${image}: no sources`);
    continue;
  }

  failed = true;
  console.error(
    hits > 0
      ? `❌ ${image}: ${hits} source artifact(s)`
      : `❌ ${image}: probe returned no result`
  );
  for (const finding of findings.slice(0, 20)) {
    console.error(`   ${finding}`);
  }
}

process.exit(failed ? 1 : 0);
