#!/usr/bin/env node
/**
 * Bundle the media worker entry into a single ESM file.
 *
 * Why: the production worker image must ship compiled output only, never the
 * TypeScript source tree. Third-party packages stay external (resolved from
 * node_modules at runtime); only the repo's own `@/` modules are inlined.
 *
 * Usage: node scripts/build-worker.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

/** Mark every bare specifier other than the repo alias as external. */
const externalizePackages = {
  name: 'externalize-packages',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      const request = args.path;
      if (request.startsWith('@/')) return null; // own code → bundle
      if (request.startsWith('.') || path.isAbsolute(request)) return null;
      if (request.startsWith('node:')) return null;
      return { path: request, external: true };
    });
  },
};

await build({
  entryPoints: [path.join(rootDir, 'src/workers/media.ts')],
  outfile: path.join(rootDir, 'dist/worker/media.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  alias: { '@': path.join(rootDir, 'src') },
  plugins: [externalizePackages],
  // Strip module-boundary comments (they leak source paths) while keeping
  // runtime-visible names intact for any reflection-style code.
  minify: true,
  keepNames: true,
  legalComments: 'none',
  logLevel: 'info',
});

console.log('==> worker bundle written: dist/worker/media.mjs');
