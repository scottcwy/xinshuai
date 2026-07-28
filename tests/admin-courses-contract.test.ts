import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('courses page consumes the frozen paginated list contract', async () => {
  const courses = await read('src/routes/admin/courses/index.tsx');
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(courses, /apiGet<PageResult<unknown>>/);
  assert.match(courses, /`\/api\/admin\/courses\?\$\{params\}`/);
  assert.match(courses, /queryKey:\s*\[\s*'admin-courses',\s*page,/);
  assert.match(courses, /normalizeAdminCourse/);
  assert.match(courses, /accessPolicy/);
  assert.match(courses, /accessDays/);
  assert.match(courses, /isPublished/);
  assert.match(courses, /sortOrder/);
  assert.match(courses, /<DataTable/);
  assert.match(courses, /loading=\{listQuery\.isFetching\}/);
  assert.match(courses, /error=\{listQuery\.error\}/);
  assert.match(courses, /onRefresh=\{\(\) => listQuery\.refetch\(\)\}/);
  assert.match(courses, /apiPost<AdminCourse>\('\/api\/admin\/courses'/);
  assert.match(courses, /useForm/);
  assert.match(detail, /apiDelete/);
  assert.doesNotMatch(courses, /AdminContractRoutePage/);
});

test('course types normalize the documented and implemented field spellings', async () => {
  const types = await read('src/routes/admin/-course-types.ts');

  assert.match(types, /normalizeAdminCourse/);
  assert.match(types, /accessPolicy/);
  assert.match(types, /access_policy/);
  assert.match(types, /coverAssetId/);
  assert.match(types, /cover_asset_id/);
  assert.match(types, /isPublished/);
  assert.match(types, /is_published/);
});

test('course detail consumes frozen fields and real structure endpoints', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const courseInfo = await read(
    'src/routes/admin/courses/-course-info-section.tsx'
  );

  assert.match(detail, /createFileRoute\('\/admin\/courses\/\$courseId'\)/);
  assert.match(detail, /apiGet<AdminCourse>/);
  assert.match(detail, /queryKey: \['admin-course', courseId\]/);
  for (const field of ['isPublished', 'sortOrder']) {
    assert.match(detail, new RegExp(field));
  }
  for (const field of [
    'contentHtml',
    'coverAssetId',
    'accessPolicy',
    'accessDays',
  ]) {
    assert.match(courseInfo, new RegExp(field));
  }
  assert.match(
    detail,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/chapters/
  );
  assert.match(
    detail,
    /\/api\/admin\/chapters\/\$\{encodeURIComponent\(chapterId\)\}\/lessons/
  );
  assert.match(
    detail,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/assignments/
  );
  assert.match(
    detail,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/teachers/
  );
  assert.match(
    detail,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/publish/
  );
  assert.match(detail, /apiPatch/);
  assert.match(detail, /apiDelete/);
  assert.match(detail, /useQueries/);
  assert.match(detail, /useMutation/);
  assert.match(
    detail,
    /retrying=\{courseQuery\.isFetching\}|retrying=\{queryFetching\}/
  );
  assert.match(detail, /invalidateQueries/);
  assert.doesNotMatch(detail, /AdminContractRoutePage/);
});
