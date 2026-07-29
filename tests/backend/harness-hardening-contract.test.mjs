import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (relativePath) => readFileSync(`${root}/${relativePath}`, 'utf8');

function tracked(relativePath) {
  execFileSync('git', ['ls-files', '--error-unmatch', relativePath], {
    cwd: root,
    stdio: 'pipe',
  });
}

test('production smoke includes symmetric teacher object-isolation checks', () => {
  const smoke = read('scripts/integration-smoke.mjs');
  const workflow = read('.github/workflows/production-readiness.yml');
  const acceptance = read('docs/backend/OPERATIONS_ACCEPTANCE.md');

  for (const name of [
    'INTEGRATION_TEACHER_A_EMAIL',
    'INTEGRATION_TEACHER_A_PASSWORD',
    'INTEGRATION_TEACHER_B_EMAIL',
    'INTEGRATION_TEACHER_B_PASSWORD',
    'INTEGRATION_TEACHER_A_COURSE_ID',
    'INTEGRATION_TEACHER_B_COURSE_ID',
    'INTEGRATION_TEACHER_A_SUBMISSION_ID',
    'INTEGRATION_TEACHER_B_SUBMISSION_ID',
    'INTEGRATION_TEACHER_A_MEDIA_ASSET_ID',
    'INTEGRATION_TEACHER_B_MEDIA_ASSET_ID',
  ]) {
    assert.match(workflow, new RegExp(name));
    assert.match(smoke, new RegExp(name));
    assert.match(acceptance, new RegExp(name));
  }

  assert.match(smoke, /INTEGRATION_TEACHER_ISOLATION_SMOKE/);
  assert.match(smoke, /teacher A|teacher-a|teacherA/i);
  assert.match(smoke, /teacher B|teacher-b|teacherB/i);
  assert.match(smoke, /\/api\/admin\/courses\//);
  assert.match(smoke, /\/api\/admin\/submissions\//);
  assert.match(smoke, /\/api\/admin\/media-assets\//);
  assert.match(smoke, /teacher A denied unbound course/);
  assert.match(smoke, /teacher B denied other teacher submission/);
  assert.match(smoke, /teacher A denied other teacher private media/);
  assert.match(smoke, /,\s*403,/);
  assert.match(smoke, /,\s*404,/);
  assert.match(acceptance, /教师|teacher/i);
  assert.match(acceptance, /course_teacher/);
  assert.match(acceptance, /403/);
  assert.match(acceptance, /404/);
});

test('dashboard templates use scoped API namespaces and request-level RBAC', () => {
  const page = read('.claude/skills/new-page/SKILL.md');
  const module = read('.claude/skills/new-module/SKILL.md');
  const combined = `${page}\n${module}`;

  assert.doesNotMatch(combined, /\/api\/<feature>/);
  assert.doesNotMatch(combined, /\/api\/<name>/);
  assert.match(combined, /\/api\/admin\/<(?:feature|name)>/);
  assert.match(combined, /\/api\/me\/<(?:feature|name)>/);
  assert.match(combined, /requireManagementRole|requireAdminPermission/);
  assert.match(combined, /requirePermission/);
  assert.match(combined, /requireCoursePermission/);
  assert.match(combined, /course_teacher|对象归属|object ownership/i);
  assert.doesNotMatch(module, /auth\.api\.getSession/);
});

test('new-module schema instructions point at tracked dialect templates', () => {
  const skill = read('.claude/skills/new-module/SKILL.md');
  const setup = read('scripts/db-setup.mjs');
  const gitignore = read('.gitignore');

  for (const template of [
    'src/config/db/schema.sqlite.ts',
    'src/config/db/schema.postgres.ts',
    'src/config/db/schema.mysql.ts',
  ]) {
    assert.equal(
      existsSync(`${root}/${template}`),
      true,
      `missing ${template}`
    );
    tracked(template);
    assert.match(skill, new RegExp(template.replaceAll('.', '\\.')));
  }

  assert.match(skill, /schema\.ts[\s\S]*generated|generated[\s\S]*schema\.ts/i);
  assert.match(skill, /never edit|不要.*修改|不可提交/i);
  assert.match(skill, /pnpm db:setup/);
  assert.match(setup, /schema\.(sqlite|postgres|mysql)\.ts/);
  assert.match(setup, /copyFileSync\(src, dst\)/);
  assert.match(gitignore, /src\/config\/db\/schema\.ts/);
  assert.doesNotMatch(
    skill,
    /If a new table is needed, add it to `src\/config\/db\/schema\.ts`/
  );
});

test('pre-commit keeps lint-staged and blocks on the deterministic scanner', () => {
  const hook = read('.husky/pre-commit');
  const securitySkill = read('.claude/skills/security-scan/SKILL.md');
  const packageJson = JSON.parse(read('package.json'));

  assert.match(hook, /lint-staged/);
  assert.match(
    hook,
    /\.claude\/skills\/security-scan\/scripts\/scan_staged\.py/
  );
  assert.match(hook, /set -e|&&/);
  assert.ok(
    hook.indexOf('lint-staged') < hook.indexOf('scan_staged.py'),
    'scan must inspect the final staged content after lint-staged'
  );
  assert.match(securitySkill, /scan_staged\.py/);
  assert.equal(typeof packageJson['lint-staged'], 'object');
});

test('quick-start and clone skills keep defaults, paths, and remote changes explicit', () => {
  const quickStart = read('.claude/skills/quick-start/SKILL.md');
  const clone = read('.claude/skills/clone-website/SKILL.md');
  const deployment = read('docs/backend/DEPLOYMENT.md');

  assert.match(quickStart, /PostgreSQL.*default/i);
  assert.match(quickStart, /default to \*\*PostgreSQL\*\*/);
  assert.doesNotMatch(quickStart, /src\/app\/globals\.css/);
  assert.match(quickStart, /src\/styles\/globals\.css/);
  assert.match(
    quickStart,
    /content-source URL alone does not trigger cloning/i
  );
  assert.match(quickStart, /Never add, remove, or change a Git remote/);
  assert.match(clone, /explicitly wants to clone/i);
  assert.match(clone, /content source does not trigger this skill/i);
  assert.doesNotMatch(clone, /src\/app\/globals\.css/);
  assert.match(clone, /src\/styles\/globals\.css/);
  assert.match(clone, /Do not add, remove, or change Git remotes/);
  assert.match(deployment, /production-readiness\.yml/);
  assert.match(deployment, /OPS_BASE_URL/);
  assert.match(deployment, /target_revision/);
  assert.match(deployment, /required checks/);
});

test('plan-only scenario keeps edits at zero until explicit execute approval', () => {
  const instructions = read('AGENTS.md');

  assert.match(instructions, /`plan-only`[\s\S]*?edits[\s\S]*?保持为零/);
  assert.match(
    instructions,
    /`plan-only`[\s\S]*?(?:禁止编辑文件|禁止[^\n]*编辑文件)/
  );
  assert.match(
    instructions,
    /`execute`[\s\S]*?只有用户[\s\S]*?明确批准[\s\S]*?才能进入 execute/
  );
  assert.match(instructions, /批准只覆盖明确列出的范围/);
});

test('rollback scenario blocks handoff until clean diff is recorded against the baseline', () => {
  const instructions = read('AGENTS.md');

  assert.match(
    instructions,
    /`rollback`[\s\S]*?记录执行前任务基线[\s\S]*?git diff --check/
  );
  assert.match(
    instructions,
    /`handoff`[\s\S]*?git diff --check[\s\S]*?任务所属 diff[\s\S]*?执行前基线/
  );
  assert.match(
    instructions,
    /收口记录至少包含 `baseline`、`finalStatus`、`diffCheck`、`taskDiff` 和 `handoff`/
  );
  assert.match(instructions, /git reset --hard/);
  assert.match(instructions, /git checkout --/);
  assert.match(instructions, /必须阻止 handoff/);
});
