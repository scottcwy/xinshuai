-- Backfill for the teacher assignment workflow (expand phase).
-- Fail closed: refuse to run while any active assignment's course cannot be
-- derived from an active lesson binding, instead of guessing or deleting.
DO $$
DECLARE
	orphan_count integer;
	dangling_count integer;
BEGIN
	SELECT count(*) INTO orphan_count
	FROM "assignment" a
	WHERE a."deleted_at" IS NULL
		AND a."course_id" IS NULL
		AND NOT EXISTS (
			SELECT 1 FROM "lesson" l
			WHERE l."assignment_id" = a.id AND l."deleted_at" IS NULL
		);
	IF orphan_count > 0 THEN
		RAISE EXCEPTION
			'assignment backfill blocked: % active assignment(s) have no active lesson binding, so their course cannot be derived; resolve them manually first',
			orphan_count;
	END IF;

	SELECT count(*) INTO dangling_count
	FROM "lesson" l
	JOIN "assignment" a ON a.id = l."assignment_id"
	WHERE l."deleted_at" IS NULL AND a."deleted_at" IS NOT NULL;
	IF dangling_count > 0 THEN
		RAISE EXCEPTION
			'assignment backfill blocked: % active lesson(s) reference soft-deleted assignments; resolve them manually first',
			dangling_count;
	END IF;
END $$;
--> statement-breakpoint
UPDATE "assignment" a
SET "course_id" = derived."course_id"
FROM (
	SELECT l."assignment_id", ch."course_id"
	FROM "lesson" l
	JOIN "chapter" ch ON ch.id = l."chapter_id"
	WHERE l."deleted_at" IS NULL AND l."assignment_id" IS NOT NULL
) derived
WHERE a.id = derived."assignment_id"
	AND a."deleted_at" IS NULL
	AND a."course_id" IS NULL;
--> statement-breakpoint
INSERT INTO "assignment_version" (
	"id", "assignment_id", "version_no", "name", "content_doc",
	"document_schema_version", "change_note", "created_by", "created_at"
)
SELECT
	gen_random_uuid()::text,
	a.id,
	1,
	a."name",
	CASE
		WHEN coalesce(a."content_text", '') <> '' THEN jsonb_build_object(
			'type', 'doc',
			'content', jsonb_build_array(jsonb_build_object(
				'type', 'paragraph',
				'content', jsonb_build_array(jsonb_build_object(
					'type', 'text',
					'text', a."content_text"
				))
			))
		)
		ELSE jsonb_build_object(
			'type', 'doc',
			'content', jsonb_build_array(jsonb_build_object('type', 'paragraph'))
		)
	END,
	1,
	'Backfilled from legacy assignment content',
	NULL,
	a."created_at"
FROM "assignment" a
WHERE a."deleted_at" IS NULL
	AND a."course_id" IS NOT NULL
	AND NOT EXISTS (
		SELECT 1 FROM "assignment_version" v WHERE v."assignment_id" = a.id
	);
--> statement-breakpoint
UPDATE "assignment" a
SET "current_version_id" = v.id, "published_version_id" = v.id
FROM "assignment_version" v
WHERE v."assignment_id" = a.id
	AND v."version_no" = 1
	AND a."deleted_at" IS NULL
	AND a."current_version_id" IS NULL;
--> statement-breakpoint
INSERT INTO "lesson_assignment" (
	"lesson_id", "assignment_id", "sort_order", "created_by", "created_at"
)
SELECT l.id, l."assignment_id", 0, NULL, l."created_at"
FROM "lesson" l
WHERE l."deleted_at" IS NULL AND l."assignment_id" IS NOT NULL
ON CONFLICT ("lesson_id", "assignment_id") DO NOTHING;
--> statement-breakpoint
UPDATE "submission" s
SET "assignment_version_id" = a."published_version_id"
FROM "assignment" a
WHERE a.id = s."assignment_id"
	AND s."assignment_version_id" IS NULL
	AND a."published_version_id" IS NOT NULL;
--> statement-breakpoint
UPDATE "submission_review" r
SET "feedback_doc" = jsonb_build_object(
	'type', 'doc',
	'content', jsonb_build_array(jsonb_build_object(
		'type', 'paragraph',
		'content', jsonb_build_array(jsonb_build_object(
			'type', 'text',
			'text', r."feedback"
		))
	))
)
WHERE r."feedback_doc" IS NULL AND coalesce(r."feedback", '') <> '';
