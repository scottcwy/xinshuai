import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');

function parseVersion(specifier) {
  const match = /^(?:\^|~|>=)?(\d+)\.(\d+)\.(\d+)$/.exec(specifier);
  assert.ok(match, `unsupported dependency version specifier: ${specifier}`);
  return match.slice(1).map(Number);
}

function assertMinimumVersion(specifier, minimum) {
  const actual = parseVersion(specifier);
  assert.ok(
    actual[0] > minimum[0] ||
      (actual[0] === minimum[0] &&
        (actual[1] > minimum[1] ||
          (actual[1] === minimum[1] && actual[2] >= minimum[2]))),
    `${specifier} is below the required security floor ${minimum.join('.')}`
  );
}

async function readPackageJson() {
  const source = await fs.readFile(path.join(root, 'package.json'), 'utf8');
  return JSON.parse(source);
}

test('better-auth declares a version with the patched security fixes', async () => {
  const packageJson = await readPackageJson();

  assertMinimumVersion(packageJson.dependencies['better-auth'], [1, 6, 13]);
});

test('drizzle-orm declares a version with the patched identifier escaping fix', async () => {
  const packageJson = await readPackageJson();

  assertMinimumVersion(packageJson.dependencies['drizzle-orm'], [0, 45, 2]);
});

test('uuid declares a version with the patched buffer bounds check', async () => {
  const packageJson = await readPackageJson();

  assertMinimumVersion(packageJson.dependencies.uuid, [13, 0, 1]);
});

test('transitive dependencies are pinned to compatible patched security versions', async () => {
  const packageJson = await readPackageJson();
  const overrides = packageJson.pnpm?.overrides ?? {};

  assert.equal(overrides['fast-uri'], '3.1.4');
  assert.equal(overrides['ip-address'], '10.1.1');
  assert.equal(overrides.hono, '4.12.30');
  assert.equal(overrides.qs, '6.15.2');
  assert.equal(overrides['brace-expansion'], '5.0.8');
  assert.equal(overrides['js-yaml'], '4.3.0');
  assert.equal(overrides['kysely@^0.28.12'], '0.28.17');
  assert.equal(overrides['linkify-it'], '5.0.2');
  assert.equal(overrides.next, '16.2.6');
  assert.equal(overrides.postcss, '8.5.18');
  assert.equal(overrides.undici, '7.28.0');
  assert.equal(overrides.sharp, '0.35.0');
  assert.equal(overrides.ws, '8.21.0');
});

test('deployment documentation records the dependency security gate', async () => {
  const deployment = await fs.readFile(
    path.join(root, 'docs/backend/DEPLOYMENT.md'),
    'utf8'
  );
  const roadmap = await fs.readFile(
    path.join(root, 'docs/backend/ROADMAP.md'),
    'utf8'
  );

  assert.match(
    deployment,
    /better-auth.*1\.6\.13.*drizzle-orm.*0\.45\.2.*uuid.*13\.0\.1/s
  );
  assert.match(roadmap, /依赖安全.*`VERIFIED`/s);
});
