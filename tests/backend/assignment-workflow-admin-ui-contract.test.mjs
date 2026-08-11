import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('assignment doc editor mirrors the server whitelist policy', async () => {
  const wrapper = await read('src/components/assignment-doc-editor.tsx');
  assert.match(wrapper, /export function emptyAssignmentDoc/);
  assert.match(wrapper, /export function sanitizeAssignmentDoc/);
  assert.match(wrapper, /export function assignmentDocHasText/);
  assert.match(wrapper, /export function AssignmentDocEditor/);
  // 共享编辑器与 policy.ts DOC_NODE_TYPES 对齐（表格 + 资产节点）
  const source = await read('src/components/editor/assignment-editor.tsx');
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
    'table',
    'tableRow',
    'tableHeader',
    'tableCell',
    'assetImage',
    'assetVideo',
    'assetFile',
  ]) {
    assert.match(source, new RegExp(`'${node}'`), `missing node ${node}`);
  }
  // 服务端不接受的扩展必须显式关闭
  assert.match(source, /horizontalRule:\s*false/);
  assert.match(source, /underline:\s*false/);
  // link 只允许 https
  assert.match(source, /https:\/\/\S/);
  // 场景化工具栏共享一份实现，禁止复制第二套编辑器
  assert.match(source, /AssignmentEditorScene/);
  assert.match(source, /scene: AssignmentEditorScene/);
});

test('assignment media client rejects a video MIME mismatch even with an allowed extension', async () => {
  const { validateAssignmentUploads } =
    await import('../../src/components/editor/media-upload.ts');
  const result = validateAssignmentUploads(
    [],
    [
      new File([Buffer.from('not a video')], 'editor-short-video.mp4', {
        type: 'video/avi',
      }),
    ]
  );
  assert.equal(result?.code, 'type-not-allowed');
});

test('assignment media client enforces MIME and extension pairs', async () => {
  const { validateAssignmentUploads } =
    await import('../../src/components/editor/media-upload.ts');
  for (const file of [
    new File(['x'], 'wrong.mp4', { type: 'video/webm' }),
    new File(['x'], 'wrong.png', { type: 'image/jpeg' }),
    new File(['x'], 'wrong.csv', { type: 'text/plain' }),
  ]) {
    assert.equal(
      validateAssignmentUploads([], [file])?.code,
      'type-not-allowed'
    );
  }
});

test('assignment video authorization response is validated at runtime', async () => {
  const { assertAssignmentVideoAuthorization } =
    await import('../../src/components/editor/media-upload.ts');
  assert.throws(
    () =>
      assertAssignmentVideoAuthorization({
        sessionId: 'session-1',
        assetId: '',
        key: 'assignment-media/u/a/original.mp4',
        bucket: 'bucket-1',
        region: 'ap-nanjing',
        credentials: {},
      }),
    /授权响应无效/
  );
  assert.throws(
    () =>
      assertAssignmentVideoAuthorization({
        provider: 'legacy-s3',
        sessionId: 'session-1',
        assetId: 'asset-1',
        key: 'assignment-media/u/a/original.mp4',
        bucket: 'bucket-1',
        region: 'us-east-1',
        credentials: {
          tmpSecretId: 'tmp-id',
          tmpSecretKey: 'tmp-key',
          token: 'token',
        },
        uploadUrl: 'http://127.0.0.1:19000/presigned',
        contentType: 'video/mp4',
      }),
    /授权响应无效/
  );
});

test('assignment video confirm accepts processing without claiming the asset is ready', async () => {
  const mediaUpload =
    await import('../../src/components/editor/media-upload.ts');
  assert.equal(
    typeof mediaUpload.assertAssignmentVideoConfirmResponse,
    'function'
  );

  const response = {
    asset: {
      id: 'asset-1',
      kind: 'video',
      status: 'processing',
      mimeType: 'video/mp4',
    },
  };
  assert.deepEqual(
    mediaUpload.assertAssignmentVideoConfirmResponse(response, 'video/mp4'),
    { assetId: 'asset-1', status: 'processing' }
  );
  assert.throws(
    () =>
      mediaUpload.assertAssignmentVideoConfirmResponse(
        {
          asset: {
            ...response.asset,
            status: 'ready',
          },
        },
        'video/mp4'
      ),
    /processing|处理中/
  );
  const source = await read('src/components/editor/media-upload.ts');
  assert.match(source, /status: uploadResult\.status/);
  assert.match(source, /item\.status === 'processing'/);
});

test('assignment media client does not accept a failed or mismatched asset envelope', async () => {
  const { assertAssignmentUploadReady } =
    await import('../../src/components/editor/media-upload.ts');
  assert.throws(
    () =>
      assertAssignmentUploadReady(
        {
          asset: {
            id: 'asset-1',
            kind: 'image',
            status: 'failed',
            mimeType: 'image/png',
            errorMessage: 'MIME mismatch',
          },
        },
        { kind: 'image', mimeType: 'image/png' }
      ),
    /MIME mismatch/
  );
  assert.throws(
    () =>
      assertAssignmentUploadReady(
        {
          asset: {
            id: 'asset-1',
            kind: 'attachment',
            status: 'ready',
            mimeType: 'application/pdf',
          },
        },
        { kind: 'image', mimeType: 'image/png' }
      ),
    /上传未完成|MIME/
  );
  assert.equal(
    assertAssignmentUploadReady(
      {
        asset: {
          id: 'asset-1',
          kind: 'image',
          status: 'ready',
          mimeType: 'image/png',
        },
      },
      { kind: 'image', mimeType: 'image/png' }
    ),
    'asset-1'
  );
});

test('assignment editor registers media node schemas before inserting uploaded assets', async () => {
  const source = await read('src/components/editor/assignment-editor.tsx');
  const extensionsStart = source.indexOf('function buildExtensions');
  const toolbarStart = source.indexOf('// ─── Toolbar');
  assert.ok(extensionsStart >= 0, 'editor extensions builder must exist');
  assert.ok(
    toolbarStart > extensionsStart,
    'extensions builder boundary is invalid'
  );
  const extensions = source.slice(extensionsStart, toolbarStart);

  for (const node of ['assetImage', 'assetVideo', 'assetFile']) {
    assert.match(
      extensions,
      new RegExp(`assetNodeSpec\\('${node}'\\)`),
      `missing registered media node ${node}`
    );
  }
  assert.match(
    source,
    /<NodeViewWrapper[\s\S]*data-asset-type=/,
    'media React node views must use the TipTap NodeViewWrapper contract'
  );
});

test('learner submission remounts the editor after success to reset upload state', async () => {
  const source = await read('src/components/learner/assignment-workspace.tsx');
  assert.match(
    source,
    /const \[editorRevision, setEditorRevision\] = useState\(0\)/
  );
  assert.match(source, /setEditorRevision\(\(current\) => current \+ 1\)/);
  assert.match(source, /<AssignmentEditor\s+key=\{editorRevision\}/s);
});

test('course assignments admin page drives the versioned workflow with independent pages', async () => {
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );
  assert.match(
    source,
    /createFileRoute\('\/admin\/courses\/\$courseId_\/assignments\/'\)/
  );
  // 列表/表单拆分为布局路由 + index：父路由只渲染 Outlet，
  // 子页面（/new、/edit、/versions）不再与列表同屏堆叠
  const layout = await read(
    'src/routes/admin/courses/$courseId_/assignments.tsx'
  );
  assert.match(
    layout,
    /createFileRoute\('\/admin\/courses\/\$courseId_\/assignments'\)/
  );
  assert.match(layout, /<Outlet \/>/);
  assert.doesNotMatch(layout, /useQuery/);
  assert.doesNotMatch(layout, /useMutation/);
  // course-scoped 列表；新建/编辑进入独立页面（spec §4）
  assert.match(
    source,
    /\/api\/admin\/courses\/\$\{encodeURIComponent\(courseId\)\}\/assignments/
  );
  assert.match(source, /assignments\/new/);
  assert.match(source, /assignments\/\$\{assignment\.id\}\/edit/);
  // 列表不再承载编辑表单（spec 验收 1）
  assert.doesNotMatch(source, /AssignmentEditorDialog/);
  assert.doesNotMatch(source, /AssignmentDocEditor/);
  // 乐观锁：发布带 expectedCurrentVersionId
  assert.match(source, /expectedCurrentVersionId/);
  // 版本历史 + 恢复 + 发布端点
  assert.match(source, /\/versions/);
  assert.match(source, /\/restore/);
  assert.match(source, /\/publish/);
  // 小节绑定 read-modify-write：GET 再 PUT 整体替换
  assert.match(
    source,
    /apiGet<\{\s*assignmentIds: string\[\];\s*updatedAt: string;\s*\}>\(\s*`\/api\/admin\/lessons\//
  );
  assert.match(source, /apiPut<unknown>\(\s*`\/api\/admin\/lessons\//);
  // 对象权限：页面用 assignments.read / assignments.write，而非 admin 角色
  assert.match(source, /'assignments\.read'/);
  assert.match(source, /'assignments\.write'/);
  assert.doesNotMatch(source, /hasManagementRole\('admin'\)/);
  // 教师流程禁止依赖无课程范围的全局作业列表
  assert.doesNotMatch(source, /pageQuery\('\/api\/admin\/assignments'/);
  // 独立编辑页存在并复用共享编辑器
  const form = await read('src/routes/admin/-assignment-form.tsx');
  assert.match(form, /AssignmentEditor/);
  assert.match(form, /scene="publisher"/);
  assert.match(form, /保存为新版本/);
  assert.match(form, /发布当前版本/);
});

test('assignment creation defers media context until a real assignment exists', async () => {
  const form = await read('src/routes/admin/-assignment-form.tsx');

  assert.doesNotMatch(form, /assignmentId: assignmentId \|\| ''/);
  // 创建模式在拿到真实草稿 ID 前 mediaContext 必须为 undefined（spec §5）
  assert.match(
    form,
    /const effectiveAssignmentId =\s*mode === 'edit' \? assignmentId\?\.trim\(\) : draftAssignmentId;/
  );
  assert.match(form, /if \(!effectiveAssignmentId\) return undefined;/);
  assert.match(form, /media=\{mediaContext\}/);
  assert.match(
    form,
    /onEnsureMedia=\{mode === 'create' \? ensureMediaContext : undefined\}/
  );
  // 首次媒体操作前先创建草稿：名称/正文未填写时拒绝上传
  assert.match(form, /请先填写作业名称，再上传媒体/);
  assert.match(form, /请先填写作业正文，再上传媒体/);
});

test('assignment creation navigates to the returned assignment edit page', async () => {
  const form = await read('src/routes/admin/-assignment-form.tsx');

  assert.match(form, /createdAssignmentIdFromResponse\(created\)/);
  assert.match(form, /草稿已创建，但接口未返回有效的作业 ID，无法进入编辑页面/);
  assert.match(
    form,
    /to: '\/admin\/courses\/\$courseId\/assignments\/\$assignmentId\/edit'/
  );
  assert.match(form, /assignmentId: targetAssignmentId/);
  assert.match(form, /ignoreBlocker: true/);
});

test('assignment media paths remain assignment-scoped and never use an empty id', async () => {
  const media = await read('src/components/editor/media-upload.ts');
  const editor = await read('src/components/editor/assignment-editor.tsx');

  assert.match(
    media,
    /`\/api\/admin\/courses\/\$\{scope\.courseId\}\/assignments\/\$\{scope\.assignmentId\}\/media`/
  );
  assert.match(media, /\$\{base\}\/video\/authorize/);
  assert.match(media, /\$\{base\}\/video\/confirm/);
  assert.match(media, /\$\{base\}\/video\/cancel/);
  // 访问路径使用规范化后的 assignmentId；空 ID 在 mediaBaseUrl 处 fail closed
  assert.match(
    editor,
    /\/api\/admin\/courses\/\$\{scope\.courseId\}\/assignments\/\$\{normalizedAssignmentId\}\/media\/\$\{assetId\}\/access/
  );
  assert.match(media, /媒体上传需要有效的作业上下文，请先创建草稿/);
  assert.doesNotMatch(media, /\/assignments\/\/media/);
  assert.doesNotMatch(editor, /\/assignments\/\/media/);
});

test('assignment pages fail closed when the teacher is not bound to the course', async () => {
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );
  const form = await read('src/routes/admin/-assignment-form.tsx');

  assert.match(source, /enabled: canRead && courseQuery\.isSuccess/);
  assert.match(
    source,
    /enabled: canRead && courseQuery\.isSuccess && !courseQuery\.isFetching/
  );
  assert.match(
    source,
    /if \(courseQuery\.isPending \|\| courseQuery\.isFetching\)/
  );
  assert.match(
    source,
    /courseQuery\.error instanceof ApiError\s*&&\s*courseQuery\.error\.isForbidden/
  );
  assert.doesNotMatch(source, /未命名课程/);

  assert.match(form, /queryKey: \['admin-course', courseId\]/);
  assert.match(form, /courseQuery\.isError/);
  assert.match(
    form,
    /courseQuery\.error instanceof ApiError\s*&&\s*courseQuery\.error\.isForbidden/
  );
  assert.match(
    form,
    /enabled:\s*[\s\S]*?courseQuery\.isSuccess\s*&&\s*!courseQuery\.isFetching/
  );
  assert.match(
    form,
    /if \(courseQuery\.isPending \|\| courseQuery\.isFetching\)/
  );
});

test('assignment deletion requires exact name confirmation', async () => {
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );

  assert.match(source, /deleteConfirmation/);
  assert.match(source, /deleteConfirmation === deleteTarget\.name/);
  assert.match(source, /id="assignment-delete-confirm"/);
  assert.match(source, /disabled=\{!canConfirmDelete\}/);
});

test('assignment writes lock rapid clicks and settle all versioned list caches', async () => {
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );
  const form = await read('src/routes/admin/-assignment-form.tsx');

  assert.match(source, /publishLockRef/);
  assert.match(source, /restoreLockRef/);
  assert.match(source, /deleteLockRef/);
  assert.match(source, /setPublishFailure\(null\)/);
  assert.match(source, /await invalidateAssignments\(/);
  assert.match(source, /解绑/);
  assert.match(form, /writeLockRef/);
  assert.match(form, /await queryClient\.invalidateQueries/);
});

test('assignment reads do not render cached data during background refresh', async () => {
  const detail = await read('src/routes/admin/courses/$courseId.tsx');
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );
  const form = await read('src/routes/admin/-assignment-form.tsx');

  assert.match(
    detail,
    /if \(courseQuery\.isPending \|\| courseQuery\.isFetching\)/
  );
  assert.match(
    source,
    /assignmentsQuery\.isSuccess\s*&&\s*!assignmentsQuery\.isFetching/
  );
  assert.match(
    source,
    /versionsQuery\.isSuccess\s*&&\s*!versionsQuery\.isFetching/
  );
  assert.match(source, /bindingContentReady/);
  assert.match(
    form,
    /if \(\s*mode === 'edit'\s*&&\s*\(detailQuery\.isPending\s*\|\|\s*detailQuery\.isFetching\)\s*\)/
  );
});

test('lesson assignment replacement uses an optimistic binding version', async () => {
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );
  const route = await read(
    'src/routes/api/admin/lessons/$lessonId/assignments.ts'
  );
  const service = await read('src/modules/assignments/service.ts');

  assert.match(source, /expectedUpdatedAt: current\.updatedAt/);
  assert.match(route, /typeof body\.expectedUpdatedAt !== 'string'/);
  assert.match(route, /expectedUpdatedAt: body\.expectedUpdatedAt/);
  assert.match(service, /expectedUpdatedAt/);
  assert.match(service, /eq\(lesson\.updatedAt, expectedUpdatedAt\)/);
  assert.match(service, /updatedAt: .*toISOString/);
});

test('restoring an assignment invalidates direct version detail caches', async () => {
  const source = await read(
    'src/routes/admin/courses/$courseId_/assignments/index.tsx'
  );
  const form = await read('src/routes/admin/-assignment-form.tsx');

  assert.match(
    source,
    /queryKey: \['admin-assignment-version', assignmentId\]/
  );
  assert.match(form, /queryKey: \['admin-assignment-version', assignmentId\]/);
});

test('course detail page no longer depends on the global assignment list', async () => {
  const source = await read('src/routes/admin/courses/$courseId.tsx');
  assert.doesNotMatch(source, /pageQuery\('\/api\/admin\/assignments'/);
  assert.doesNotMatch(source, /AssignmentCreateForm/);
  assert.doesNotMatch(source, /assignmentOptionsFromChapters/);
  assert.doesNotMatch(source, /isTeacherScopeBlocked/);
  assert.match(source, /normalizeAdminCourseAssignment/);
  assert.match(source, /'admin-course-assignments', courseId/);
  // 链接到课程作业管理页
  assert.match(source, /\/admin\/courses\/\$\{courseId\}\/assignments/);
});

test('lesson assignment binding route supports GET for read-modify-write', async () => {
  const route = await read(
    'src/routes/api/admin/lessons/$lessonId/assignments.ts'
  );
  assert.match(route, /listLessonAssignmentIds/);
  assert.match(route, /'assignments\.read'/);
  assert.match(route, /handlers: \{ GET, PUT \}/);

  const service = await read('src/modules/assignments/service.ts');
  assert.match(service, /export async function listLessonAssignmentIds/);
});

test('admin course types expose versioned assignment normalizers', async () => {
  const source = await read('src/routes/admin/-course-types.ts');
  assert.match(source, /export interface AdminCourseAssignment/);
  assert.match(source, /export interface AdminAssignmentDetail/);
  assert.match(source, /export function normalizeAdminCourseAssignment/);
  assert.match(source, /export function normalizeAdminAssignmentDetail/);
  assert.match(source, /export function normalizeAdminAssignmentVersion/);
  assert.match(source, /hasUnpublishedChanges/);
});

test('grading page consumes the unified derived queue and review invalidation contract', async () => {
  const source = await read('src/routes/admin/grading.tsx');
  const dialog = await read('src/routes/admin/-grading-review-dialog.tsx');
  const shared = await read('src/routes/admin/-grading-shared.tsx');
  // 统一队列：跨课程 /api/admin/grading，课程筛选只使用 managed course options
  assert.doesNotMatch(source, /pageQuery\('\/api\/admin\/assignments'/);
  assert.doesNotMatch(source, /courseStructureQueries/);
  assert.doesNotMatch(source, /isTeacherScopeBlocked/);
  assert.match(source, /aria-label="课程筛选"/);
  assert.match(source, /params\.set\('courseId', courseIdFilter\)/);
  assert.match(source, /api\/admin\/grading\?\$\{params\}/);
  // 事实推导批改队列：默认 pending，保留四类筛选
  assert.match(source, /statusFilter = statusParam \?\? 'pending'/);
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
  // 提交详情 + 原作业版本链接
  assert.match(
    source,
    /\/api\/admin\/submissions\/\$\{encodeURIComponent\(activeSubmission!\.id\)\}/
  );
  assert.match(dialog, /查看原作业/);
});

test('dead global-assignment option helpers are removed from admin types', async () => {
  const source = await read('src/routes/admin/-course-types.ts');
  assert.doesNotMatch(source, /AdminAssignmentOption/);
  assert.doesNotMatch(source, /mergeAdminAssignmentOptions/);
  assert.doesNotMatch(source, /filterAdminAssignmentOptionsByCourse/);
  assert.doesNotMatch(source, /normalizeAdminAssignmentOption/);
});

test('assignment creation bootstraps a real draft before media upload', async () => {
  const form = await read('src/routes/admin/-assignment-form.tsx');
  const media = await read('src/components/editor/media-upload.ts');

  assert.match(form, /onEnsureMedia/);
  assert.match(form, /createdAssignmentIdFromResponse\(/);
  assert.match(form, /createdAssignmentVersionIdFromResponse\(/);
  assert.match(form, /assignments\/\$assignmentId\/edit/);
  assert.doesNotMatch(form, /assignmentId: assignmentId \|\| ''/);
  assert.match(media, /scope: UploadScope \| null/);
  assert.doesNotMatch(media, /assignments\/\/media/);
});
