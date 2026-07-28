/**
 * 教师对象级权限隔离 — 真实集成测试
 *
 * 运行: pnpm test:teacher-isolation
 * 前提: dev server 在 localhost:3000, PostgreSQL 已 migrate, RBAC 已 seed
 */
import { randomUUID } from 'node:crypto';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const BASE = process.env.TEST_BASE_URL ?? 'http://localhost:3000';
const ORIGIN = 'http://localhost:3000'; // must match APP_URL for CSRF
const PASSWORD = 'TestPass!2024x';

// ---------------------------------------------------------------------------
// IDs (deterministic prefix for cleanup)
// ---------------------------------------------------------------------------
const P = `iso-${Date.now().toString(36)}`;
const ids = {
  teacherA: `${P}-ta`,
  teacherB: `${P}-tb`,
  admin: `${P}-adm`,
  learnerA: `${P}-la`,
  learnerB: `${P}-lb`,
  courseA: `${P}-ca`,
  courseB: `${P}-cb`,
  chapterA: `${P}-cha`,
  chapterB: `${P}-chb`,
  lessonA: `${P}-lea`,
  lessonB: `${P}-leb`,
  assignA: `${P}-aa`,
  assignB: `${P}-ab`,
  assignVerA: `${P}-ava`,
  assignVerB: `${P}-avb`,
  courseVerA: `${P}-cva`,
  courseVerB: `${P}-cvb`,
  ctA: `${P}-cta`,
  ctB: `${P}-ctb`,
  subA: `${P}-sa`,
  subB: `${P}-sb`,
  reviewA: `${P}-ra`,
  reviewB: `${P}-rb`,
  mediaVideoA: `${P}-mva`,
  mediaVideoB: `${P}-mvb`,
  mediaAttachA: `${P}-maa`,
  mediaAttachB: `${P}-mab`,
  attachRowA: `${P}-ata`,
  attachRowB: `${P}-atb`,
  urA: `${P}-ura`,
  urB: `${P}-urb`,
  urAdm: `${P}-uradm`,
};

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------
let db: any;

async function connectDb() {
  const postgres = (await import('postgres')).default;
  db = postgres(process.env.DATABASE_URL!, { max: 2 });
}

async function sql(text: string, ...params: unknown[]) {
  return db.unsafe(text, params as any[]);
}

// ---------------------------------------------------------------------------
// Scrypt password hash (better-auth format: salt:key)
// ---------------------------------------------------------------------------
async function hashPassword(password: string) {
  const { scrypt, randomBytes } = await import('node:crypto');
  const { promisify } = await import('node:util');
  const scryptAsync = promisify(scrypt);
  const salt = randomBytes(16).toString('hex');
  const key = (await scryptAsync(password, salt, 64, {
    N: 16384,
    maxmem: 64 * 1024 * 1024,
    r: 16,
    p: 1,
  })) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------
async function seed() {
  const pwHash = await hashPassword(PASSWORD);
  const now = new Date().toISOString();

  // Users
  for (const [id, name, email] of [
    [ids.teacherA, 'Teacher A', `${P}-ta@test.local`],
    [ids.teacherB, 'Teacher B', `${P}-tb@test.local`],
    [ids.admin, 'Admin', `${P}-adm@test.local`],
    [ids.learnerA, 'Learner A', `${P}-la@test.local`],
    [ids.learnerB, 'Learner B', `${P}-lb@test.local`],
  ] as const) {
    await sql(
      `INSERT INTO "user" (id, name, email, email_verified, is_active, created_at, updated_at, utm_source, ip, locale)
       VALUES ($1,$2,$3,true,true,$4,$4,'','','')
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name`,
      id,
      name,
      email,
      now
    );
    await sql(
      `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES ($1,$2,'credential',$3,$4,$5,$5)
       ON CONFLICT (id) DO UPDATE SET password=EXCLUDED.password`,
      `${P}-acc-${id}`,
      id,
      id,
      pwHash,
      now
    );
  }

  // Roles: query only — never create or modify shared RBAC config
  const [teacherRole] = await sql(
    `SELECT id FROM role WHERE name='teacher' AND status='active' LIMIT 1`
  );
  const [adminRole] = await sql(
    `SELECT id FROM role WHERE name='admin' AND status='active' LIMIT 1`
  );
  if (!teacherRole)
    throw new Error('FATAL: role "teacher" not found — run init-rbac first');
  if (!adminRole)
    throw new Error('FATAL: role "admin" not found — run init-rbac first');

  // User-role bindings
  await sql(
    `INSERT INTO user_role (id, user_id, role_id, created_at, updated_at) VALUES ($1,$2,$3,$4,$4) ON CONFLICT (id) DO NOTHING`,
    ids.urA,
    ids.teacherA,
    teacherRole.id,
    now
  );
  await sql(
    `INSERT INTO user_role (id, user_id, role_id, created_at, updated_at) VALUES ($1,$2,$3,$4,$4) ON CONFLICT (id) DO NOTHING`,
    ids.urB,
    ids.teacherB,
    teacherRole.id,
    now
  );
  await sql(
    `INSERT INTO user_role (id, user_id, role_id, created_at, updated_at) VALUES ($1,$2,$3,$4,$4) ON CONFLICT (id) DO NOTHING`,
    ids.urAdm,
    ids.admin,
    adminRole.id,
    now
  );

  // Courses
  for (const [id, title] of [
    [ids.courseA, 'Course Alpha'],
    [ids.courseB, 'Course Beta'],
  ] as const) {
    await sql(
      `INSERT INTO course (id, title, category, excerpt, content_html, access_policy, is_published, draft_version, sort_order, created_at, updated_at)
       VALUES ($1,$2,'test','excerpt','<p>content</p>','free',true,1,0,$3,$3)
       ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title`,
      id,
      title,
      now
    );
  }

  // Assignments first (FK target for assignment_version)
  for (const [id, courseId, name] of [
    [ids.assignA, ids.courseA, 'Assignment Alpha'],
    [ids.assignB, ids.courseB, 'Assignment Beta'],
  ] as const) {
    await sql(
      `INSERT INTO assignment (id, course_id, name, content_html, content_text, created_at, updated_at)
       VALUES ($1,$2,$3,'<p>hw</p>','hw',$4,$4)
       ON CONFLICT (id) DO NOTHING`,
      id,
      courseId,
      name,
      now
    );
  }

  // Assignment versions (FK references assignment)
  for (const [verId, assignId, name] of [
    [ids.assignVerA, ids.assignA, 'Assignment Alpha v1'],
    [ids.assignVerB, ids.assignB, 'Assignment Beta v1'],
  ] as const) {
    await sql(
      `INSERT INTO assignment_version (id, assignment_id, version_no, name, content_doc, document_schema_version, created_at)
       VALUES ($1,$2,1,$3,'{"type":"doc","content":[]}'::jsonb,1,$4)
       ON CONFLICT (id) DO NOTHING`,
      verId,
      assignId,
      name,
      now
    );
  }

  // Set current_version_id and published_version_id on assignments
  await sql(
    `UPDATE assignment SET current_version_id=$1, published_version_id=$1, updated_at=$2 WHERE id=$3`,
    ids.assignVerA,
    now,
    ids.assignA
  );
  await sql(
    `UPDATE assignment SET current_version_id=$1, published_version_id=$1, updated_at=$2 WHERE id=$3`,
    ids.assignVerB,
    now,
    ids.assignB
  );

  // Course versions (with full snapshot)
  for (const [
    cvId,
    courseId,
    teacherId,
    chapterId,
    lessonId,
    assignId,
    assignVerId,
    videoAssetId,
  ] of [
    [
      ids.courseVerA,
      ids.courseA,
      ids.teacherA,
      ids.chapterA,
      ids.lessonA,
      ids.assignA,
      ids.assignVerA,
      ids.mediaVideoA,
    ],
    [
      ids.courseVerB,
      ids.courseB,
      ids.teacherB,
      ids.chapterB,
      ids.lessonB,
      ids.assignB,
      ids.assignVerB,
      ids.mediaVideoB,
    ],
  ] as const) {
    const snapshot = JSON.stringify({
      id: courseId,
      title: courseId === ids.courseA ? 'Course Alpha' : 'Course Beta',
      category: 'test',
      excerpt: 'excerpt',
      contentHtml: '<p>content</p>',
      coverAssetId: null,
      accessPolicy: 'free',
      accessDays: null,
      sortOrder: 0,
      draftVersion: 1,
      teacherUserIds: [teacherId],
      chapters: [
        {
          id: chapterId,
          courseId,
          title: 'Chapter 1',
          sortOrder: 0,
          lessons: [
            {
              id: lessonId,
              chapterId,
              title: 'Lesson 1',
              description: null,
              videoAssetId,
              isRequired: true,
              sortOrder: 0,
              assignments: [
                {
                  assignmentId: assignId,
                  assignmentVersionId: assignVerId,
                  sortOrder: 0,
                  availableFrom: null,
                  dueAt: null,
                  maxAttempts: null,
                },
              ],
            },
          ],
        },
      ],
    });
    await sql(
      `INSERT INTO course_version (id, course_id, version_no, draft_version, title, category, excerpt, content_html, access_policy, sort_order, snapshot_json, created_at)
       VALUES ($1,$2,1,1,$3,'test','excerpt','<p>content</p>','free',0,$4::jsonb,$5)
       ON CONFLICT (id) DO UPDATE SET snapshot_json=EXCLUDED.snapshot_json`,
      cvId,
      courseId,
      courseId === ids.courseA ? 'Course Alpha' : 'Course Beta',
      snapshot,
      now
    );
  }

  // Set published_version_id on courses
  await sql(
    `UPDATE course SET published_version_id=$1 WHERE id=$2`,
    ids.courseVerA,
    ids.courseA
  );
  await sql(
    `UPDATE course SET published_version_id=$1 WHERE id=$2`,
    ids.courseVerB,
    ids.courseB
  );

  // Chapters
  for (const [id, courseId] of [
    [ids.chapterA, ids.courseA],
    [ids.chapterB, ids.courseB],
  ] as const) {
    await sql(
      `INSERT INTO chapter (id, course_id, title, sort_order, created_at, updated_at)
       VALUES ($1,$2,'Chapter 1',0,$3,$3) ON CONFLICT (id) DO NOTHING`,
      id,
      courseId,
      now
    );
  }

  // Lessons (with video_asset_id for media reference)
  await sql(
    `INSERT INTO lesson (id, chapter_id, title, video_asset_id, is_required, sort_order, created_at, updated_at)
     VALUES ($1,$2,'Lesson 1',$3,true,0,$4,$4) ON CONFLICT (id) DO UPDATE SET video_asset_id=EXCLUDED.video_asset_id`,
    ids.lessonA,
    ids.chapterA,
    ids.mediaVideoA,
    now
  );
  await sql(
    `INSERT INTO lesson (id, chapter_id, title, video_asset_id, is_required, sort_order, created_at, updated_at)
     VALUES ($1,$2,'Lesson 1',$3,true,0,$4,$4) ON CONFLICT (id) DO UPDATE SET video_asset_id=EXCLUDED.video_asset_id`,
    ids.lessonB,
    ids.chapterB,
    ids.mediaVideoB,
    now
  );

  // Course-teacher bindings
  await sql(
    `INSERT INTO course_teacher (id, course_id, teacher_user_id, assigned_by, created_at)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
    ids.ctA,
    ids.courseA,
    ids.teacherA,
    ids.admin,
    now
  );
  await sql(
    `INSERT INTO course_teacher (id, course_id, teacher_user_id, assigned_by, created_at)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
    ids.ctB,
    ids.courseB,
    ids.teacherB,
    ids.admin,
    now
  );

  // Media assets — video (for playback)
  for (const [id, createdBy] of [
    [ids.mediaVideoA, ids.teacherA],
    [ids.mediaVideoB, ids.teacherB],
  ] as const) {
    await sql(
      `INSERT INTO media_asset (id, kind, bucket_class, title, source_key, manifest_key, status, created_by, owner_user_id, created_at, updated_at)
       VALUES ($1,'video','private-business','Video',$2,$3,'ready',$4,$4,$5,$5)
       ON CONFLICT (id) DO UPDATE SET manifest_key=EXCLUDED.manifest_key`,
      id,
      `media/source/${randomUUID()}/original.mp4`,
      `media/hls/${randomUUID()}/master.m3u8`,
      createdBy,
      now
    );
  }

  // Submissions
  await sql(
    `INSERT INTO submission (id, assignment_id, user_id, attempt_no, content_html, assignment_version_id, is_late, submitted_at)
     VALUES ($1,$2,$3,1,'<p>answer A</p>',$4,false,$5)
     ON CONFLICT (id) DO NOTHING`,
    ids.subA,
    ids.assignA,
    ids.learnerA,
    ids.assignVerA,
    now
  );
  await sql(
    `INSERT INTO submission (id, assignment_id, user_id, attempt_no, content_html, assignment_version_id, is_late, submitted_at)
     VALUES ($1,$2,$3,1,'<p>answer B</p>',$4,false,$5)
     ON CONFLICT (id) DO NOTHING`,
    ids.subB,
    ids.assignB,
    ids.learnerB,
    ids.assignVerB,
    now
  );

  // Reviews
  await sql(
    `INSERT INTO submission_review (id, submission_id, reviewer_id, grade, feedback, created_at)
     VALUES ($1,$2,$3,90,'Good A',$4) ON CONFLICT (id) DO NOTHING`,
    ids.reviewA,
    ids.subA,
    ids.teacherA,
    now
  );
  await sql(
    `INSERT INTO submission_review (id, submission_id, reviewer_id, grade, feedback, created_at)
     VALUES ($1,$2,$3,85,'Good B',$4) ON CONFLICT (id) DO NOTHING`,
    ids.reviewB,
    ids.subB,
    ids.teacherB,
    now
  );

  // Media assets — attachment (for download)
  for (const [id, subUserId] of [
    [ids.mediaAttachA, ids.learnerA],
    [ids.mediaAttachB, ids.learnerB],
  ] as const) {
    await sql(
      `INSERT INTO media_asset (id, kind, bucket_class, title, source_key, status, owner_user_id, created_by, created_at, updated_at)
       VALUES ($1,'attachment','private-business','File',$2,'ready',$3,$3,$4,$4)
       ON CONFLICT (id) DO UPDATE SET source_key=EXCLUDED.source_key`,
      id,
      `attachments/${subUserId}/${randomUUID()}/original.pdf`,
      subUserId,
      now
    );
  }

  // Submission attachments
  await sql(
    `INSERT INTO submission_attachment (id, submission_id, asset_id, original_name, size_bytes, created_at)
     VALUES ($1,$2,$3,'fileA.pdf',1024,$4) ON CONFLICT (id) DO NOTHING`,
    ids.attachRowA,
    ids.subA,
    ids.mediaAttachA,
    now
  );
  await sql(
    `INSERT INTO submission_attachment (id, submission_id, asset_id, original_name, size_bytes, created_at)
     VALUES ($1,$2,$3,'fileB.pdf',2048,$4) ON CONFLICT (id) DO NOTHING`,
    ids.attachRowB,
    ids.subB,
    ids.mediaAttachB,
    now
  );
}

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------
async function cleanup() {
  // 1. Break circular FK: assignment ↔ assignment_version
  await sql(
    `UPDATE assignment SET current_version_id=NULL, published_version_id=NULL WHERE id LIKE '${P}%'`
  );
  // 2. Break course → course_version FK
  await sql(
    `UPDATE course SET published_version_id=NULL WHERE id LIKE '${P}%'`
  );
  // 3. Delete in FK-safe order (children before parents)
  const tables = [
    'submission_attachment',
    'submission_review',
    'submission',
    'assignment_version',
    'assignment',
    'lesson',
    'chapter',
    'course_teacher',
    'course_version',
    'course',
    'media_asset',
    'user_role',
    'account',
  ];
  for (const t of tables) {
    await sql(`DELETE FROM ${t} WHERE id LIKE '${P}%'`);
  }
  await sql(`DELETE FROM "user" WHERE id LIKE '${P}%'`);
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
const cookies: Record<string, string> = {};

async function signIn(userId: string, label: string) {
  const email = `${P}-${label}@test.local`;
  const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (res.status !== 200) {
    throw new Error(
      `sign-in failed for ${label}: ${res.status} ${await res.text()}`
    );
  }
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const token = setCookie
    .map((c) => c.match(/better-auth\.session_token=([^;]+)/)?.[1])
    .find(Boolean);
  if (!token) throw new Error(`no session cookie for ${label}`);
  cookies[label] = token;
}

async function req(
  method: string,
  path: string,
  label: string,
  body?: unknown
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {
    Cookie: `better-auth.session_token=${cookies[label]}`,
    Origin: ORIGIN,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json };
}

// ---------------------------------------------------------------------------
// Assertion engine
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
  } else {
    failed++;
    const msg = `FAIL: ${name}${detail ? ` — ${detail}` : ''}`;
    failures.push(msg);
    console.error(msg);
  }
}

/** Assert exact course-level denial: 403 + FORBIDDEN + 无权访问该课程 */
function assertForbidden(name: string, res: { status: number; json: any }) {
  const ok =
    res.status === 403 &&
    res.json?.code === 'FORBIDDEN' &&
    res.json?.message === '无权访问该课程';
  assert(
    name,
    ok,
    ok ? undefined : `got ${res.status} ${JSON.stringify(res.json)}`
  );
}

/** Assert success (2xx) */
function assertOk(name: string, res: { status: number; json: any }) {
  assert(
    name,
    res.status >= 200 && res.status < 300,
    `got ${res.status} ${JSON.stringify(res.json)?.slice(0, 200)}`
  );
}

/** Assert response body does NOT contain sensitive strings */
function assertNoLeak(
  name: string,
  res: { status: number; json: any },
  secrets: string[]
) {
  const raw = JSON.stringify(res.json ?? '');
  const leaked = secrets.filter((s) => raw.includes(s));
  assert(name, leaked.length === 0, `leaked: ${leaked.join(', ')}`);
}

// ---------------------------------------------------------------------------
// DB state verification for write operations
// ---------------------------------------------------------------------------
async function assertNoStateChange(
  name: string,
  query: string,
  expectedCount: number
) {
  const rows = await sql(query);
  const count = Number(rows[0]?.count ?? rows.length);
  assert(
    name,
    count === expectedCount,
    `expected ${expectedCount}, got ${count}`
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log('=== Teacher Object-Level Isolation Test ===\n');
  await connectDb();

  try {
    console.log('[seed] Creating fixtures...');
    await seed();
    console.log('[seed] Done.\n');

    // Auth
    console.log('[auth] Signing in...');
    await signIn(ids.teacherA, 'ta');
    await signIn(ids.teacherB, 'tb');
    await signIn(ids.admin, 'adm');
    console.log('[auth] Done.\n');

    // Sensitive strings that must never appear in denied responses
    const secretsA = [
      'Course Alpha',
      'Assignment Alpha',
      'answer A',
      'fileA.pdf',
    ];
    const secretsB = [
      'Course Beta',
      'Assignment Beta',
      'answer B',
      'fileB.pdf',
    ];

    // =========================================================================
    // SECTION 1: teacherA → courseB (all must be 403 FORBIDDEN)
    // =========================================================================
    console.log('[S1] teacherA → courseB (cross-course denial)');

    let r = await req('GET', `/api/admin/courses/${ids.courseB}`, 'ta');
    assertForbidden('S1 course detail', r);
    assertNoLeak('S1 course detail no-leak', r, secretsB);

    r = await req('GET', `/api/admin/courses/${ids.courseB}/chapters`, 'ta');
    assertForbidden('S1 chapters list', r);
    assertNoLeak('S1 chapters no-leak', r, secretsB);

    r = await req('GET', `/api/admin/chapters/${ids.chapterB}/lessons`, 'ta');
    assertForbidden('S1 lessons list', r);
    assertNoLeak('S1 lessons no-leak', r, secretsB);

    r = await req('GET', `/api/admin/courses/${ids.courseB}/assignments`, 'ta');
    assertForbidden('S1 assignments list', r);

    r = await req('GET', `/api/admin/assignments/${ids.assignB}`, 'ta');
    assertForbidden('S1 assignment detail', r);
    assertNoLeak('S1 assignment no-leak', r, secretsB);

    r = await req(
      'GET',
      `/api/admin/assignments/${ids.assignB}/versions`,
      'ta'
    );
    assertForbidden('S1 assignment versions', r);

    r = await req(
      'GET',
      `/api/admin/assignments/${ids.assignB}/submissions`,
      'ta'
    );
    assertForbidden('S1 submissions list', r);

    r = await req('GET', `/api/admin/submissions/${ids.subB}/reviews`, 'ta');
    assertForbidden('S1 reviews list', r);

    r = await req(
      'GET',
      `/api/admin/learner-progress?courseId=${ids.courseB}`,
      'ta'
    );
    assertForbidden('S1 learner progress', r);

    r = await req('GET', `/api/admin/courses/${ids.courseB}/versions`, 'ta');
    assertForbidden('S1 course versions', r);

    r = await req('GET', `/api/admin/courses/${ids.courseB}/teachers`, 'ta');
    assertForbidden('S1 course teachers', r);

    // Write operations — must be denied AND produce no state change
    r = await req('POST', `/api/admin/courses/${ids.courseB}/publish`, 'ta', {
      expectedDraftVersion: 1,
    });
    assertForbidden('S1 publish denied', r);
    await assertNoStateChange(
      'S1 publish no state change',
      `SELECT count(*) as count FROM course_version WHERE course_id='${ids.courseB}' AND version_no > 1`,
      0
    );

    r = await req('POST', `/api/admin/courses/${ids.courseB}/unpublish`, 'ta', {
      expectedDraftVersion: 1,
    });
    assertForbidden('S1 unpublish denied', r);
    await assertNoStateChange(
      'S1 unpublish no state change',
      `SELECT count(*) as count FROM course WHERE id='${ids.courseB}' AND is_published=false`,
      0
    );

    r = await req('POST', `/api/admin/submissions/${ids.subB}/reviews`, 'ta', {
      grade: 100,
      feedback: 'hacked',
    });
    assertForbidden('S1 create review denied', r);
    await assertNoStateChange(
      'S1 review no state change',
      `SELECT count(*) as count FROM submission_review WHERE submission_id='${ids.subB}' AND feedback='hacked'`,
      0
    );

    r = await req(
      'POST',
      `/api/admin/submission-reviews/${ids.reviewB}/invalidate`,
      'ta',
      { reason: 'hacked' }
    );
    assertForbidden('S1 invalidate denied', r);
    await assertNoStateChange(
      'S1 invalidate no state change',
      `SELECT count(*) as count FROM submission_review WHERE id='${ids.reviewB}' AND invalidated_at IS NOT NULL`,
      0
    );

    // =========================================================================
    // SECTION 2: teacherB → courseA (symmetric denial)
    // =========================================================================
    console.log('[S2] teacherB → courseA (symmetric denial)');

    r = await req('GET', `/api/admin/courses/${ids.courseA}`, 'tb');
    assertForbidden('S2 course detail', r);
    assertNoLeak('S2 course detail no-leak', r, secretsA);

    r = await req(
      'GET',
      `/api/admin/assignments/${ids.assignA}/submissions`,
      'tb'
    );
    assertForbidden('S2 submissions list', r);

    r = await req('POST', `/api/admin/submissions/${ids.subA}/reviews`, 'tb', {
      grade: 0,
      feedback: 'intruder',
    });
    assertForbidden('S2 create review denied', r);
    await assertNoStateChange(
      'S2 review no state change',
      `SELECT count(*) as count FROM submission_review WHERE submission_id='${ids.subA}' AND feedback='intruder'`,
      0
    );

    // =========================================================================
    // SECTION 3: teacherA → courseA (legitimate access)
    // =========================================================================
    console.log('[S3] teacherA → courseA (legitimate access)');

    r = await req('GET', `/api/admin/courses/${ids.courseA}`, 'ta');
    assertOk('S3 course detail', r);

    r = await req('GET', `/api/admin/courses/${ids.courseA}/chapters`, 'ta');
    assertOk('S3 chapters list', r);

    r = await req('GET', `/api/admin/chapters/${ids.chapterA}/lessons`, 'ta');
    assertOk('S3 lessons list', r);

    r = await req('GET', `/api/admin/courses/${ids.courseA}/assignments`, 'ta');
    assertOk('S3 assignments list', r);

    r = await req('GET', `/api/admin/assignments/${ids.assignA}`, 'ta');
    assertOk('S3 assignment detail', r);

    r = await req(
      'GET',
      `/api/admin/assignments/${ids.assignA}/versions`,
      'ta'
    );
    assertOk('S3 assignment versions', r);

    r = await req(
      'GET',
      `/api/admin/assignments/${ids.assignA}/submissions`,
      'ta'
    );
    assertOk('S3 submissions list', r);

    r = await req('GET', `/api/admin/submissions/${ids.subA}/reviews`, 'ta');
    assertOk('S3 reviews list', r);

    r = await req(
      'GET',
      `/api/admin/learner-progress?courseId=${ids.courseA}`,
      'ta'
    );
    assertOk('S3 learner progress', r);

    r = await req('GET', `/api/admin/courses/${ids.courseA}/versions`, 'ta');
    assertOk('S3 course versions', r);

    r = await req('GET', `/api/admin/courses/${ids.courseA}/teachers`, 'ta');
    assertOk('S3 course teachers', r);

    // =========================================================================
    // SECTION 4: admin → both courses (full access)
    // =========================================================================
    console.log('[S4] admin → both courses');

    r = await req('GET', `/api/admin/courses/${ids.courseA}`, 'adm');
    assertOk('S4 admin courseA', r);

    r = await req('GET', `/api/admin/courses/${ids.courseB}`, 'adm');
    assertOk('S4 admin courseB', r);

    r = await req(
      'GET',
      `/api/admin/assignments/${ids.assignB}/submissions`,
      'adm'
    );
    assertOk('S4 admin submissions B', r);

    r = await req('GET', `/api/admin/submissions/${ids.subA}/reviews`, 'adm');
    assertOk('S4 admin reviews A', r);

    // =========================================================================
    // SECTION 5: Media playback token (object-level via lesson reference)
    // =========================================================================
    console.log('[S5] Media playback token');

    // teacherA → mediaVideoA (referenced by lessonA in courseA) → 200
    r = await req(
      'POST',
      `/api/admin/media-assets/${ids.mediaVideoA}/playback-token`,
      'ta'
    );
    assertOk('S5 teacherA → mediaA 200', r);
    assert(
      'S5 teacherA → mediaA has token',
      typeof r.json?.data?.playbackToken === 'string',
      JSON.stringify(r.json)?.slice(0, 200)
    );

    // teacherA → mediaVideoB (referenced by lessonB in courseB) → 404 NOT_FOUND
    r = await req(
      'POST',
      `/api/admin/media-assets/${ids.mediaVideoB}/playback-token`,
      'ta'
    );
    assert(
      'S5 teacherA → mediaB 404',
      r.status === 404 && r.json?.code === 'NOT_FOUND',
      `got ${r.status} ${JSON.stringify(r.json)}`
    );
    assertNoLeak('S5 mediaB no-leak', r, secretsB);

    // teacherB → mediaVideoB → 200
    r = await req(
      'POST',
      `/api/admin/media-assets/${ids.mediaVideoB}/playback-token`,
      'tb'
    );
    assertOk('S5 teacherB → mediaB 200', r);

    // teacherB → mediaVideoA → 404
    r = await req(
      'POST',
      `/api/admin/media-assets/${ids.mediaVideoA}/playback-token`,
      'tb'
    );
    assert(
      'S5 teacherB → mediaA 404',
      r.status === 404 && r.json?.code === 'NOT_FOUND',
      `got ${r.status} ${JSON.stringify(r.json)}`
    );

    // admin → both → 200
    r = await req(
      'POST',
      `/api/admin/media-assets/${ids.mediaVideoA}/playback-token`,
      'adm'
    );
    assertOk('S5 admin → mediaA 200', r);
    r = await req(
      'POST',
      `/api/admin/media-assets/${ids.mediaVideoB}/playback-token`,
      'adm'
    );
    assertOk('S5 admin → mediaB 200', r);

    // =========================================================================
    // SECTION 6: Attachment download token (course-level permission)
    // =========================================================================
    console.log('[S6] Attachment download token');

    // teacherA → attachRowA (courseA) → 200
    r = await req(
      'POST',
      `/api/admin/submission-attachments/${ids.attachRowA}/download-token`,
      'ta'
    );
    assertOk('S6 teacherA → attachA 200', r);
    assert(
      'S6 teacherA → attachA has url',
      typeof r.json?.data?.downloadUrl === 'string',
      JSON.stringify(r.json)?.slice(0, 200)
    );

    // teacherA → attachRowB (courseB) → 403 FORBIDDEN
    r = await req(
      'POST',
      `/api/admin/submission-attachments/${ids.attachRowB}/download-token`,
      'ta'
    );
    assertForbidden('S6 teacherA → attachB 403', r);
    assertNoLeak('S6 attachB no-leak', r, secretsB);

    // teacherB → attachRowB (courseB) → 200
    r = await req(
      'POST',
      `/api/admin/submission-attachments/${ids.attachRowB}/download-token`,
      'tb'
    );
    assertOk('S6 teacherB → attachB 200', r);

    // teacherB → attachRowA (courseA) → 403
    r = await req(
      'POST',
      `/api/admin/submission-attachments/${ids.attachRowA}/download-token`,
      'tb'
    );
    assertForbidden('S6 teacherB → attachA 403', r);

    // admin → both → 200
    r = await req(
      'POST',
      `/api/admin/submission-attachments/${ids.attachRowA}/download-token`,
      'adm'
    );
    assertOk('S6 admin → attachA 200', r);
    r = await req(
      'POST',
      `/api/admin/submission-attachments/${ids.attachRowB}/download-token`,
      'adm'
    );
    assertOk('S6 admin → attachB 200', r);

    // =========================================================================
    // Summary
    // =========================================================================
    console.log('\n=== RESULTS ===');
    console.log(
      `Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`
    );
    if (failures.length > 0) {
      console.log('\nFailures:');
      for (const f of failures) console.log(`  ${f}`);
    }
  } finally {
    console.log('\n[cleanup] Removing fixtures...');
    await cleanup();
    await db.end();
    console.log('[cleanup] Done.');
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(2);
});
