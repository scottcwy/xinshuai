import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

describe('learner route surface', () => {
  const routes = [
    'src/routes/learn/route.tsx',
    'src/routes/learn/index.tsx',
    'src/routes/learn/courses/$courseId.tsx',
    'src/routes/learn/courses/$courseId/lessons/$lessonId.tsx',
    'src/routes/learn/assignments/$assignmentId.tsx',
    'src/routes/learn/access.tsx',
  ];

  it('provides every frozen learner route', () => {
    for (const route of routes) {
      assert.equal(existsSync(new URL(route, root)), true, route);
    }
  });

  it('uses one course list request without card progress requests', () => {
    const source = `${read('src/routes/learn/index.tsx')}\n${read(
      'src/hooks/use-learner-courses.ts'
    )}`;
    assert.match(source, /\/api\/me\/courses/);
    assert.doesNotMatch(source, /courses\/\$\{[^}]+\}\/progress/);
    assert.doesNotMatch(source, /learning-overview/);
  });

  it('keeps historical courses on public structure and history progress', () => {
    const source = read('src/routes/learn/courses/$courseId/index.tsx');
    assert.match(source, /\/api\/public\/courses\/\$\{courseId\}/);
    assert.match(source, /accessState === 'historical'/);
    assert.match(source, /\/api\/me\/courses\/\$\{courseId\}\/progress/);
    assert.match(source, /\/api\/me\/courses\/\$\{courseId\}\/assignments/);
  });

  it('renders nested lesson routes through the course layout outlet', () => {
    const source = read('src/routes/learn/courses/$courseId.tsx');
    assert.match(source, /from '@tanstack\/react-router'/);
    assert.match(source, /<Outlet\s*\/>/);
  });

  it('loads standalone assignment metadata and enforces its access state', () => {
    const source = read('src/routes/learn/assignments/$assignmentId.tsx');
    assert.match(source, /\/api\/me\/assignments\/\$\{assignmentId\}/);
    assert.match(
      source,
      /historical=\{assignmentQuery\.data\.accessState === 'historical'\}/
    );
    assert.match(source, /assignment=\{assignmentQuery\.data\.assignment\}/);
  });
});

describe('learner playback', () => {
  it('keeps HLS lifecycle independent from parent progress refreshes', () => {
    const source = read('src/components/learner/hls-player.tsx');
    const route = read(
      'src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'
    );

    assert.match(source, /onSavePositionRef = useRef/);
    assert.match(source, /onSyncErrorRef = useRef/);
    assert.match(source, /createProgressSaveQueue/);
    assert.match(source, /\}, \[authorization\?\.manifestUrl, lessonId\]\);/);
    assert.doesNotMatch(
      source,
      /\}, \[authorization\?\.manifestUrl, authorize, flushPosition\]\);/
    );
    assert.doesNotMatch(
      source,
      /\}, \[authorize, initialPosition, lessonId\]\);/
    );
    assert.match(route, /const handleSyncError = useCallback\(/);
    assert.match(route, /onSyncError=\{handleSyncError\}/);
  });

  it('uses hls.js with native HLS fallback and deterministic cleanup', () => {
    const source = read('src/components/learner/hls-player.tsx');
    assert.match(source, /from 'hls\.js'/);
    assert.match(source, /canPlayType\('application\/vnd\.apple\.mpegurl'\)/);
    assert.match(source, /Hls\.isSupported\(\)/);
    assert.ok(
      source.indexOf('Hls.isSupported()') <
        source.indexOf("video.canPlayType('application/vnd.apple.mpegurl')"),
      'Hls.js must be preferred before the native HLS fallback'
    );
    assert.match(source, /hls\.destroy\(\)/);
    assert.match(source, /removeAttribute\('src'\)/);
    assert.match(source, /video\.load\(\)/);
    assert.match(source, /shouldRenewPlaybackToken/);
    assert.match(source, /window\.addEventListener\('pagehide'/);
    assert.match(source, /window\.removeEventListener\('pagehide'/);
    assert.match(source, /keepalive: true/);
    assert.match(source, /removeEventListener\('error', handleNativeError\)/);
  });

  it('prefers hls.js when both hls.js and native HLS are supported', () => {
    const source = read('src/components/learner/hls-player.tsx');
    const hlsBranch = source.indexOf('if (Hls.isSupported())');
    const nativeBranch = source.indexOf(
      "else if (video.canPlayType('application/vnd.apple.mpegurl'))"
    );

    assert.ok(hlsBranch >= 0);
    assert.ok(nativeBranch > hlsBranch);
  });

  it('applies a refreshed initial position without rebuilding the media instance', () => {
    const source = read('src/components/learner/hls-player.tsx');

    assert.match(source, /hasPlaybackStartedRef = useRef\(false\)/);
    assert.match(
      source,
      /useEffect\(\(\) => \{[\s\S]*initialPosition[\s\S]*video\.currentTime[\s\S]*\}, \[initialPosition\]\);/
    );
    assert.match(source, /\}, \[authorization\?\.manifestUrl, lessonId\]\);/);
  });

  it('declares hls.js as a runtime dependency', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.equal(typeof pkg.dependencies['hls.js'], 'string');
  });
});

describe('learner assignment and account contracts', () => {
  it('uses the shared scene editor and only frozen learner assignment endpoints', () => {
    const source = read('src/components/learner/assignment-workspace.tsx');
    // Reuses the shared Tiptap editor (frozen spec §7), not a second editor.
    assert.match(source, /@\/components\/editor\/assignment-editor/);
    assert.match(source, /scene="learner-submission"/);
    assert.match(
      source,
      /\/api\/me\/assignments\/\$\{assignmentId\}\/submissions/
    );
    // Media upload/access endpoints are assignment-scoped (frozen spec §10/§13).
    const uploader = read('src/components/editor/media-upload.ts');
    assert.match(
      uploader,
      /\/api\/me\/assignments\/\$\{scope\.assignmentId\}\/media/
    );
    assert.match(uploader, /\$\{base\}\/video\/authorize/);
    assert.match(uploader, /\$\{base\}\/video\/confirm/);
    assert.match(uploader, /\$\{base\}\/video\/cancel/);
    assert.match(
      source,
      /\/api\/me\/submission-attachments\/\$\{(?:attachmentId|attachment\.id)\}\/download-token/
    );
    assert.doesNotMatch(source, /\/api\/admin\//);
    assert.doesNotMatch(source, /\/api\/me\/attachments/);
  });

  it('offers MP4 and WebM as learner submission attachments', () => {
    const source = read('src/components/editor/media-upload.ts');
    assert.match(source, /video\/mp4/);
    assert.match(source, /video\/webm/);
    const workspace = read('src/components/learner/assignment-workspace.tsx');
    assert.match(workspace, /contentDoc/);
    assert.match(workspace, /expectedAssignmentVersionId/);
  });

  it('uses the frozen profile and email-change endpoints', () => {
    const page = read('src/routes/settings/profile.tsx');
    const form = read('src/routes/settings/-settings-form.tsx');
    assert.match(page, /\/api\/me\/profile/);
    assert.match(form, /\/api\/me\/profile/);
    assert.match(form, /\/api\/me\/email-change/);
    assert.doesNotMatch(`${page}\n${form}`, /\/api\/user\//);
  });

  it('preserves a safe callback for an already authenticated session', () => {
    const source = read('src/routes/(auth)/sign-in.tsx');
    assert.match(source, /sessionPending \|\| !paramsReady/);
    assert.match(source, /router\.push\(afterLoginUrl\)/);
  });

  it('keeps the hash when the shared settings shell redirects to sign-in', () => {
    const source = read('src/components/app-layout.tsx');
    assert.match(source, /window\.location\.hash/);
    assert.match(source, /`\$\{pathname\}\$\{search\}\$\{hash\}`/);
  });
});

describe('learner locked chapters and admin preview', () => {
  it('blocks entry to locked chapters from the directory', () => {
    const source = read(
      'src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'
    );
    assert.match(source, /chapterUnlockState === 'locked'/);
    assert.match(source, /章节尚未解锁/);
    assert.match(source, /formatUnlockHint/);
    assert.match(
      source,
      /enabled: Boolean\([\s\S]{0,160}loadedCourseVersionId &&[\s\S]{0,80}!structureQuery\.isFetching/
    );
  });

  it('course outline shows unlock hints and never links locked lessons', () => {
    const source = read('src/components/learner/course-outline.tsx');
    assert.match(source, /第[\s\S]{0,60}天 · 尚未解锁/);
    assert.match(source, /formatUnlockHint\(chapter\)/);
    assert.match(source, /if \(historical \|\| locked\)/);
    assert.match(
      source,
      /Lock className="size-3\.5 text-\[var\(--learner-quiet\)\]"/
    );
  });

  it('preview mode suppresses progress, playback, and submission writes', () => {
    const lesson = read(
      'src/routes/learn/courses/$courseId/lessons/$lessonId.tsx'
    );
    assert.match(lesson, /useLearnerPreviewPermission/);
    assert.match(lesson, /lesson\.videoAssetId && !preview/);
    assert.match(
      lesson,
      /readOnly=\{preview \|\| !lesson\.isCurrentCourseVersion\}/
    );
    assert.match(lesson, /预览模式不写入学习进度/);
    const workspace = read('src/components/learner/assignment-workspace.tsx');
    assert.match(workspace, /readOnly = false/);
    assert.match(workspace, /管理员预览模式（只读）/);
    assert.match(workspace, /不发起作业提交、附件上传或下载授权/);
  });

  it('learner shell shows the read-only banner and a return link', () => {
    const shell = read('src/components/learner/learner-shell.tsx');
    assert.match(shell, /useLearnerPreviewPermission/);
    assert.match(shell, /管理员预览模式（只读）/);
    assert.match(shell, /返回后台/);
    assert.match(shell, /href="\/admin"/);
    assert.match(shell, /退出预览/);
  });

  it('admin dashboard exposes the student preview entry', () => {
    const admin = read('src/routes/admin/route.tsx');
    assert.match(admin, /href: '\/learn\?preview=1'/);
    assert.match(admin, /m\['admin\.nav\.learner_preview'\]\(\)/);
    const hook = read('src/hooks/use-learner-preview.ts');
    assert.match(hook, /preview/);
    assert.match(hook, /admin\.access/);
  });
});
