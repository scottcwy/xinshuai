import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

const read = (path) => readFile(new URL(path, root), 'utf8');

test('assignment workflow tables exist in every dialect with frozen invariants', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const assignmentVersion = table\(/);
    assert.match(schema, /export const assignmentVersionAttachment = table\(/);
    assert.match(schema, /export const lessonAssignment = table\(/);
    assert.match(schema, /uq_assignment_version_no/);
    assert.match(schema, /uq_assignment_version_attachment_asset/);
    assert.match(schema, /ck_assignment_version_attachment_type/);
    assert.match(schema, /IN \('image', 'video'\)/);
    assert.match(
      schema,
      /primaryKey\(\{ columns: \[table\.lessonId, table\.assignmentId\] \}\)/
    );
    assert.match(schema, /idx_lesson_assignment_assignment/);
    assert.match(schema, /idx_assignment_course_created/);
  }
});

test('assignment gains course ownership, scheduling, and version pointers', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    const start = schema.indexOf(
      "export const assignment = table(\n  'assignment'"
    );
    const end = schema.indexOf('export const assignmentVersion = table(');
    const section = schema.slice(start, end);
    assert.match(
      section,
      /courseId:.*'course_id'.*\.references\(\(\) => course\.id\)/s
    );
    assert.match(section, /currentVersionId/);
    assert.match(section, /publishedVersionId/);
    assert.match(section, /availableFrom/);
    assert.match(section, /dueAt/);
    assert.match(section, /maxAttempts/);
    assert.match(section, /createdBy/);
    // Expand phase keeps legacy mirror columns until the learner agent adapts.
    assert.match(section, /contentHtml/);
    assert.match(section, /contentText/);
  }
});

test('submission binds to an assignment version and records late state; review gains rich feedback and invalidation trail', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /assignmentVersionId:.*'assignment_version_id'/s);
    assert.match(schema, /isLate:.*'is_late'/s);
    assert.match(schema, /feedbackDoc:.*'feedback_doc'/s);
    assert.match(schema, /invalidatedBy:.*'invalidated_by'/s);
    assert.match(schema, /invalidationReason:.*'invalidation_reason'/s);
  }
});

test('grading state is derived from facts, never from a queue or status table', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.doesNotMatch(schema, /grading_queue/);
    assert.doesNotMatch(schema, /submission_status/);
  }
});

test('expand migration creates the new tables and nullable compat columns', async () => {
  const migration = await read('drizzle/0011_slow_lifeguard.sql');
  assert.match(migration, /CREATE TABLE "assignment_version"/);
  assert.match(migration, /CREATE TABLE "assignment_version_attachment"/);
  assert.match(migration, /CREATE TABLE "lesson_assignment"/);
  assert.match(migration, /"content_doc" jsonb NOT NULL/);
  assert.match(migration, /ADD COLUMN "course_id" text;/);
  assert.match(migration, /ADD COLUMN "assignment_version_id" text;/);
  assert.match(
    migration,
    /ADD COLUMN "is_late" boolean DEFAULT false NOT NULL;/
  );
  assert.match(migration, /ADD COLUMN "feedback_doc" jsonb;/);
  assert.match(migration, /PRIMARY KEY\("lesson_id","assignment_id"\)/);
  // Expand phase must not drop or rewrite legacy columns.
  assert.doesNotMatch(migration, /DROP COLUMN/);
  assert.doesNotMatch(migration, /DROP TABLE/);
});

test('backfill migration fails closed on orphans and never deletes data', async () => {
  const backfill = await read('drizzle/0012_assignment_workflow_backfill.sql');
  assert.match(backfill, /RAISE EXCEPTION/);
  assert.match(backfill, /no active lesson binding/);
  assert.match(backfill, /soft-deleted assignments/);
  assert.match(backfill, /SET "course_id"/);
  assert.match(backfill, /INSERT INTO "assignment_version"/);
  assert.match(backfill, /INSERT INTO "lesson_assignment"/);
  assert.match(backfill, /SET "assignment_version_id"/);
  assert.match(backfill, /SET "feedback_doc"/);
  assert.doesNotMatch(backfill, /\bDELETE\b/);
  assert.doesNotMatch(backfill, /DROP /);
});
