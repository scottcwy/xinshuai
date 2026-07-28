-- Repair databases where 0014 recorded as applied after only part of the
-- course_version runtime projection was installed.

ALTER TABLE "course_version"
  ADD COLUMN IF NOT EXISTS "draft_version" integer,
  ADD COLUMN IF NOT EXISTS "title" text,
  ADD COLUMN IF NOT EXISTS "category" text,
  ADD COLUMN IF NOT EXISTS "excerpt" text,
  ADD COLUMN IF NOT EXISTS "content_html" text,
  ADD COLUMN IF NOT EXISTS "cover_asset_id" text,
  ADD COLUMN IF NOT EXISTS "access_policy" text,
  ADD COLUMN IF NOT EXISTS "access_days" integer,
  ADD COLUMN IF NOT EXISTS "sort_order" integer;

UPDATE "course_version"
SET
  "draft_version" = COALESCE(
    ("snapshot_json"->>'draftVersion')::integer,
    ("snapshot_json"->'course'->>'draftVersion')::integer,
    0
  ),
  "title" = COALESCE(
    "snapshot_json"->>'title',
    "snapshot_json"->'course'->>'title',
    ''
  ),
  "category" = COALESCE(
    "snapshot_json"->>'category',
    "snapshot_json"->'course'->>'category',
    ''
  ),
  "excerpt" = COALESCE(
    "snapshot_json"->>'excerpt',
    "snapshot_json"->'course'->>'excerpt',
    ''
  ),
  "content_html" = COALESCE(
    "snapshot_json"->>'contentHtml',
    "snapshot_json"->'course'->>'contentHtml',
    ''
  ),
  "cover_asset_id" = COALESCE(
    "snapshot_json"->>'coverAssetId',
    "snapshot_json"->'course'->>'coverAssetId'
  ),
  "access_policy" = COALESCE(
    "snapshot_json"->>'accessPolicy',
    "snapshot_json"->'course'->>'accessPolicy',
    'free'
  ),
  "access_days" = COALESCE(
    ("snapshot_json"->>'accessDays')::integer,
    ("snapshot_json"->'course'->>'accessDays')::integer
  ),
  "sort_order" = COALESCE(
    ("snapshot_json"->>'sortOrder')::integer,
    ("snapshot_json"->'course'->>'sortOrder')::integer,
    0
  );

ALTER TABLE "course_version"
  ALTER COLUMN "draft_version" SET NOT NULL,
  ALTER COLUMN "title" SET NOT NULL,
  ALTER COLUMN "category" SET NOT NULL,
  ALTER COLUMN "excerpt" SET NOT NULL,
  ALTER COLUMN "content_html" SET NOT NULL,
  ALTER COLUMN "access_policy" SET NOT NULL,
  ALTER COLUMN "sort_order" SET NOT NULL;
