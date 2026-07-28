import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('course operations use the frozen request fields', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const courseInfo = await read(
    'src/routes/admin/courses/-course-info-section.tsx'
  );

  for (const field of [
    'title: value.title',
    'description: value.description',
    'videoAssetId: value.videoAssetId',
    'assignmentId: value.assignmentId',
    'teacherUserIds',
  ]) {
    assert.ok(detail.includes(field), `missing frozen field mapping: ${field}`);
  }
  for (const field of [
    'accessPolicy: value.accessPolicy',
    'accessDays: value.accessDays',
  ]) {
    assert.ok(
      courseInfo.includes(field),
      `missing frozen field mapping: ${field}`
    );
  }
});

test('course operations expose admin and teacher permission boundaries in the UI', async () => {
  const route = await read('src/routes/admin/route.tsx');
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(route, /courses\.read/);
  assert.doesNotMatch(route, /courses\.write/);
  assert.match(
    detail,
    /courses\.write|courses\.publish|courses\.teachers\.write/
  );
  assert.match(detail, /hasPermission/);
});

test('course mutations retain input on failure and refresh affected queries', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const shared = await read(
    'src/routes/admin/courses/-course-detail-shared.tsx'
  );
  const chapters = await read('src/routes/admin/courses/-chapters-section.tsx');

  assert.match(detail, /AdminErrorState/);
  assert.match(shared, /AdminConflictState/);
  assert.match(detail, /onRetry/);
  assert.match(detail, /onReload/);
  assert.match(detail, /updateMutation\.variables/);
  assert.match(
    chapters,
    /mutation\.variables && mutation\.mutate\(mutation\.variables\)/
  );
  assert.match(detail, /isPending/);
  assert.match(detail, /queryClient\.invalidateQueries/);
  assert.match(detail, /courseForm\.reset\(\)/);
});

test('course detail does not fall back to stale structure after nested query errors', async () => {
  const chapters = await read('src/routes/admin/courses/-chapters-section.tsx');
  const shared = await read(
    'src/routes/admin/courses/-course-detail-shared.tsx'
  );

  assert.match(chapters, /chaptersQuery\.isError/);
  assert.match(chapters, /lessonQuery\?\.isError/);
  assert.match(shared, /timeZone: 'Asia\/Shanghai'/);
});

test('course detail loads course-scoped assignments without an admin-only gate', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(
    detail,
    /queryKey: \['admin-course-chapters', courseId\][\s\S]*enabled: Boolean\(courseId\),/
  );
  assert.match(
    detail,
    /queryKey: \['admin-course-assignments', courseId\][\s\S]*enabled: Boolean\(courseId\) && canReadAssignments,/
  );
});

test('teacher course detail relies on course-scoped assignment endpoints only', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(
    detail,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/assignments/
  );
  assert.doesNotMatch(detail, /isTeacherScopeBlocked/);
  assert.doesNotMatch(detail, /全局作业接口没有课程筛选/);
});

test('publish feedback exposes backend validation outcomes without inventing a state machine', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const shared = await read(
    'src/routes/admin/courses/-course-detail-shared.tsx'
  );

  for (const code of [
    'COURSE_INCOMPLETE',
    'MEDIA_NOT_READY',
    'FREE_COURSE_REVIEW_FORBIDDEN',
    'TEACHER_REQUIRED',
  ]) {
    assert.match(shared, new RegExp(code));
  }
  assert.match(detail, /发布前校验/);
  assert.match(detail, /ready/);
  assert.match(detail, /教师/);
});

test('teacher binding uses the frozen user list as a multi-select candidate source', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(detail, /admin-teacher-role-options/);
  assert.match(detail, /pageQuery\('\/api\/admin\/roles'/);
  assert.match(detail, /name === 'teacher'/);
  assert.match(detail, /admin-teacher-user-options/);
  assert.match(detail, /roleId/);
  assert.match(detail, /users\.read/);
  assert.match(detail, /normalizeAdminUser/);
  assert.match(detail, /teacherCandidate/);
  assert.match(detail, /teacherCandidateSearch/);
  assert.match(detail, /debouncedTeacherCandidateSearch/);
  assert.match(detail, /search: debouncedTeacherCandidateSearch/);
  assert.match(detail, /搜索教师/);
  assert.match(detail, /teacherUserIds/);
  assert.match(detail, /type="checkbox"|<Checkbox/);
  assert.match(detail, /候选教师加载失败|暂无可绑定教师/);
  assert.match(detail, /isActive/);
  assert.match(detail, /已禁用教师|已禁用/);
  assert.match(
    detail,
    /if \(canReadTeacherCandidates && teacherOpen\) \{[\s\S]*teacherRoleQuery\.refetch\(\)/
  );
});

test('teacher binding keeps candidate activity state when search filters the list', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(detail, /teacherActivityById/);
  assert.match(detail, /setTeacherActivityById/);
  assert.match(detail, /hasUnknownSelectedTeacher/);
  assert.match(detail, /hasInactiveSelectedTeacher/);
  assert.match(detail, /hasUnknownSelectedTeacher/);
  assert.match(detail, /已选教师状态尚未确认/);
});
