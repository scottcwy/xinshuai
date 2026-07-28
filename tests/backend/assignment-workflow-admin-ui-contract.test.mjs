import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = process.cwd();

function read(path) {
  return readFileSync(join(root, path), 'utf8');
}

test('assignment doc editor mirrors the server whitelist policy', () => {
  const source = read('src/components/assignment-doc-editor.tsx');
  assert.match(source, /export function emptyAssignmentDoc/);
  assert.match(source, /export function sanitizeAssignmentDoc/);
  assert.match(source, /export function assignmentDocHasText/);
  assert.match(source, /export function AssignmentDocEditor/);
  // 与 policy.ts DOC_NODE_TYPES 对齐
  for (const node of [
    'doc',
    'paragraph',
    'heading',
    'text',
    'bulletList',
    'orderedList',
    'listItem',
    'blockquote',
    'codeBlock',
    'hardBreak',
  ]) {
    assert.match(source, new RegExp(`'${node}'`), `missing node ${node}`);
  }
  // 服务端不接受的扩展必须显式关闭
  assert.match(source, /horizontalRule:\s*false/);
  assert.match(source, /underline:\s*false/);
  // link 只允许 https
  assert.match(source, /https:/i);
  assert.doesNotMatch(source, /StarterKit\b(?![\s\S]*configure)/);
});

test('course assignments admin page drives the versioned workflow', () => {
  const source = read('src/routes/admin/courses/$courseId_/assignments.tsx');
  assert.match(
    source,
    /createFileRoute\('\/admin\/courses\/\$courseId_\/assignments'\)/
  );
  // course-scoped 列表 + 创建
  assert.match(
    source,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/assignments/
  );
  // 乐观锁：更新与发布都要带 expectedCurrentVersionId
  assert.match(source, /expectedCurrentVersionId/);
  // 版本历史 + 恢复
  assert.match(source, /\/versions/);
  assert.match(source, /\/restore/);
  // 发布端点
  assert.match(source, /\/publish/);
  // 小节绑定 read-modify-write：GET 再 PUT 整体替换
  assert.match(
    source,
    /apiGet<\{ assignmentIds: string\[\] \}>\(\s*`\/api\/admin\/lessons\//
  );
  assert.match(source, /apiPut<unknown>\(\s*`\/api\/admin\/lessons\//);
  // 对象权限：页面用 assignments.read / assignments.write，而非 admin 角色
  assert.match(source, /'assignments\.read'/);
  assert.match(source, /'assignments\.write'/);
  assert.doesNotMatch(source, /hasManagementRole\('admin'\)/);
  // 教师流程禁止依赖无课程范围的全局作业列表
  assert.doesNotMatch(source, /pageQuery\('\/api\/admin\/assignments'/);
});

test('course detail page no longer depends on the global assignment list', () => {
  const source = read('src/routes/admin/courses/$courseId.tsx');
  assert.doesNotMatch(source, /pageQuery\('\/api\/admin\/assignments'/);
  assert.doesNotMatch(source, /AssignmentCreateForm/);
  assert.doesNotMatch(source, /assignmentOptionsFromChapters/);
  assert.doesNotMatch(source, /isTeacherScopeBlocked/);
  assert.match(source, /normalizeAdminCourseAssignment/);
  assert.match(source, /'admin-course-assignments', courseId/);
  // 链接到课程作业管理页
  assert.match(source, /\/admin\/courses\/\$\{courseId\}\/assignments/);
});

test('lesson assignment binding route supports GET for read-modify-write', () => {
  const route = read('src/routes/api/admin/lessons/$lessonId/assignments.ts');
  assert.match(route, /listLessonAssignmentIds/);
  assert.match(route, /'assignments\.read'/);
  assert.match(route, /handlers: \{ GET, PUT \}/);

  const service = read('src/modules/assignments/service.ts');
  assert.match(service, /export async function listLessonAssignmentIds/);
});

test('admin course types expose versioned assignment normalizers', () => {
  const source = read('src/routes/admin/-course-types.ts');
  assert.match(source, /export interface AdminCourseAssignment/);
  assert.match(source, /export interface AdminAssignmentDetail/);
  assert.match(source, /export function normalizeAdminCourseAssignment/);
  assert.match(source, /export function normalizeAdminAssignmentDetail/);
  assert.match(source, /export function normalizeAdminAssignmentVersion/);
  assert.match(source, /hasUnpublishedChanges/);
});

test('grading page consumes the derived queue and review invalidation contract', () => {
  const source = read('src/routes/admin/grading.tsx');
  const selector = read('src/routes/admin/-grading-assignment-selector.tsx');
  const dialog = read('src/routes/admin/-grading-review-dialog.tsx');
  const shared = read('src/routes/admin/-grading-shared.tsx');
  // 统一 course-scoped 路径：教师与管理员共用，无全局作业列表
  for (const file of [source, selector, dialog, shared]) {
    assert.doesNotMatch(file, /pageQuery\('\/api\/admin\/assignments'/);
    assert.doesNotMatch(file, /courseStructureQueries/);
    assert.doesNotMatch(file, /isTeacherScopeBlocked/);
  }
  assert.match(source, /pageQuery\('\/api\/admin\/courses'/);
  assert.match(
    source,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(selectedCourseId!\)\}\/assignments/
  );
  assert.match(source, /normalizeAdminCourseAssignment/);
  // 事实推导批改队列：?status= 可选筛选
  assert.match(source, /status=\$\{statusFilter\}/);
  for (const status of ['pending', 'reviewed', 'superseded', 'late']) {
    assert.match(
      shared,
      new RegExp(`'${status}'`),
      `missing queue filter ${status}`
    );
  }
  // 批改反馈走受限 Tiptap 文档，禁用 strike（服务端 FEEDBACK_MARK_TYPES 无 strike）
  assert.match(dialog, /AssignmentDocEditor/);
  assert.match(dialog, /allowStrike=\{false\}/);
  assert.match(source, /feedbackDoc: input\.feedbackDoc/);
  assert.doesNotMatch(source, /feedback: input\.feedback\b/);
  // 撤回批改：必填原因，不硬删除
  assert.match(
    source,
    /\/api\/admin\/submission-reviews\/\$\{encodeURIComponent\(input\.reviewId\)\}\/invalidate/
  );
  assert.match(source, /reason: input\.reason/);
  assert.match(source, /invalidationReason/);
});

test('dead global-assignment option helpers are removed from admin types', () => {
  const source = read('src/routes/admin/-course-types.ts');
  assert.doesNotMatch(source, /AdminAssignmentOption/);
  assert.doesNotMatch(source, /mergeAdminAssignmentOptions/);
  assert.doesNotMatch(source, /filterAdminAssignmentOptionsByCourse/);
  assert.doesNotMatch(source, /normalizeAdminAssignmentOption/);
});
