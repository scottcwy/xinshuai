DROP INDEX "idx_course_version_created";--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "created_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "course" ADD COLUMN "draft_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "course" ADD COLUMN "published_version_id" text;--> statement-breakpoint
ALTER TABLE "course" ADD COLUMN "published_at" timestamp;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "draft_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "excerpt" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "content_html" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "cover_asset_id" text;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "access_policy" text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "access_days" integer;--> statement-breakpoint
ALTER TABLE "course_version" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "course_version"
SET
	"draft_version" = COALESCE(("snapshot_json"->>'draftVersion')::integer, ("snapshot_json"->'course'->>'draftVersion')::integer, 0),
	"title" = COALESCE("snapshot_json"->>'title', "snapshot_json"->'course'->>'title', ''),
	"category" = COALESCE("snapshot_json"->>'category', "snapshot_json"->'course'->>'category', ''),
	"excerpt" = COALESCE("snapshot_json"->>'excerpt', "snapshot_json"->'course'->>'excerpt', ''),
	"content_html" = COALESCE("snapshot_json"->>'contentHtml', "snapshot_json"->'course'->>'contentHtml', ''),
	"cover_asset_id" = COALESCE("snapshot_json"->>'coverAssetId', "snapshot_json"->'course'->>'coverAssetId'),
	"access_policy" = COALESCE("snapshot_json"->>'accessPolicy', "snapshot_json"->'course'->>'accessPolicy', 'free'),
	"access_days" = COALESCE(("snapshot_json"->>'accessDays')::integer, ("snapshot_json"->'course'->>'accessDays')::integer),
	"sort_order" = COALESCE(("snapshot_json"->>'sortOrder')::integer, ("snapshot_json"->'course'->>'sortOrder')::integer, 0);--> statement-breakpoint
INSERT INTO "course_version" (
	"id", "course_id", "version_no", "draft_version", "title", "category",
	"excerpt", "content_html", "cover_asset_id", "access_policy", "access_days",
	"sort_order", "snapshot_json", "created_by", "created_at"
)
SELECT
	'migration:0014:' || c."id",
	c."id",
	COALESCE((SELECT MAX(cv."version_no") FROM "course_version" cv WHERE cv."course_id" = c."id"), 0) + 1,
	0,
	c."title",
	c."category",
	c."excerpt",
	c."content_html",
	c."cover_asset_id",
	c."access_policy",
	c."access_days",
	c."sort_order",
	jsonb_build_object(
		'id', c."id",
		'title', c."title",
		'category', c."category",
		'excerpt', c."excerpt",
		'contentHtml', c."content_html",
		'coverAssetId', c."cover_asset_id",
		'accessPolicy', c."access_policy",
		'accessDays', c."access_days",
		'sortOrder', c."sort_order",
		'draftVersion', 0,
		'teacherUserIds', COALESCE((
			SELECT jsonb_agg(ct."teacher_user_id" ORDER BY ct."teacher_user_id")
			FROM "course_teacher" ct
			WHERE ct."course_id" = c."id"
		), '[]'::jsonb),
		'chapters', COALESCE((
			SELECT jsonb_agg(
				jsonb_build_object(
					'id', ch."id",
					'courseId', ch."course_id",
					'title', ch."title",
					'sortOrder', ch."sort_order",
					'lessons', COALESCE((
						SELECT jsonb_agg(
							jsonb_build_object(
								'id', l."id",
								'chapterId', l."chapter_id",
								'title', l."title",
								'description', l."description",
								'videoAssetId', l."video_asset_id",
								'isRequired', l."is_required",
								'sortOrder', l."sort_order",
								'assignments', COALESCE((
									SELECT jsonb_agg(
										jsonb_build_object(
											'assignmentId', la."assignment_id",
											'assignmentVersionId', a."published_version_id",
											'sortOrder', la."sort_order",
											'availableFrom', a."available_from",
											'dueAt', a."due_at",
											'maxAttempts', a."max_attempts"
										)
										ORDER BY la."sort_order", la."assignment_id"
									)
									FROM "lesson_assignment" la
									JOIN "assignment" a ON a."id" = la."assignment_id"
									WHERE la."lesson_id" = l."id"
										AND a."deleted_at" IS NULL
										AND a."published_version_id" IS NOT NULL
								), CASE
									WHEN legacy."id" IS NULL THEN '[]'::jsonb
									ELSE jsonb_build_array(jsonb_build_object(
										'assignmentId', legacy."id",
										'assignmentVersionId', legacy."published_version_id",
										'sortOrder', 0,
										'availableFrom', legacy."available_from",
										'dueAt', legacy."due_at",
										'maxAttempts', legacy."max_attempts"
									))
								END)
							)
							ORDER BY l."sort_order", l."id"
						)
						FROM "lesson" l
						LEFT JOIN "assignment" legacy
							ON legacy."id" = l."assignment_id"
							AND legacy."deleted_at" IS NULL
							AND legacy."published_version_id" IS NOT NULL
						WHERE l."chapter_id" = ch."id" AND l."deleted_at" IS NULL
					), '[]'::jsonb)
				)
				ORDER BY ch."sort_order", ch."id"
			)
			FROM "chapter" ch
			WHERE ch."course_id" = c."id" AND ch."deleted_at" IS NULL
		), '[]'::jsonb)
	),
	c."created_by",
	COALESCE(c."updated_at", c."created_at", now())
FROM "course" c
WHERE c."is_published" = true AND c."deleted_at" IS NULL;--> statement-breakpoint
UPDATE "course"
SET
	"published_version_id" = 'migration:0014:' || "id",
	"published_at" = COALESCE("updated_at", "created_at", now())
WHERE "is_published" = true AND "deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "draft_version" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "title" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "category" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "excerpt" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "content_html" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "access_policy" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course_version" ALTER COLUMN "sort_order" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "course" ADD CONSTRAINT "course_published_version_id_course_version_id_fk" FOREIGN KEY ("published_version_id") REFERENCES "public"."course_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_version_created" ON "course_version" USING btree ("course_id","created_at","id");
