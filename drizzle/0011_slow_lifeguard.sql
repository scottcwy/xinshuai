CREATE TABLE "assignment_version" (
	"id" text PRIMARY KEY NOT NULL,
	"assignment_id" text NOT NULL,
	"version_no" integer NOT NULL,
	"name" text NOT NULL,
	"content_doc" jsonb NOT NULL,
	"document_schema_version" integer DEFAULT 1 NOT NULL,
	"change_note" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assignment_version_attachment" (
	"id" text PRIMARY KEY NOT NULL,
	"assignment_version_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"type" text NOT NULL,
	"title" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ck_assignment_version_attachment_type" CHECK ("assignment_version_attachment"."type" IN ('image', 'video'))
);
--> statement-breakpoint
CREATE TABLE "lesson_assignment" (
	"lesson_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_assignment_lesson_id_assignment_id_pk" PRIMARY KEY("lesson_id","assignment_id")
);
--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "course_id" text;--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "current_version_id" text;--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "published_version_id" text;--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "available_from" timestamp;--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "due_at" timestamp;--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "max_attempts" integer;--> statement-breakpoint
ALTER TABLE "assignment" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "assignment_version_id" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "is_late" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "submission_review" ADD COLUMN "feedback_doc" jsonb;--> statement-breakpoint
ALTER TABLE "submission_review" ADD COLUMN "invalidated_by" text;--> statement-breakpoint
ALTER TABLE "submission_review" ADD COLUMN "invalidation_reason" text;--> statement-breakpoint
ALTER TABLE "assignment_version" ADD CONSTRAINT "assignment_version_assignment_id_assignment_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_version" ADD CONSTRAINT "assignment_version_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_version_attachment" ADD CONSTRAINT "assignment_version_attachment_assignment_version_id_assignment_version_id_fk" FOREIGN KEY ("assignment_version_id") REFERENCES "public"."assignment_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_version_attachment" ADD CONSTRAINT "assignment_version_attachment_asset_id_media_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_assignment" ADD CONSTRAINT "lesson_assignment_lesson_id_lesson_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lesson"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_assignment" ADD CONSTRAINT "lesson_assignment_assignment_id_assignment_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_assignment" ADD CONSTRAINT "lesson_assignment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_assignment_version_no" ON "assignment_version" USING btree ("assignment_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_assignment_version_attachment_asset" ON "assignment_version_attachment" USING btree ("assignment_version_id","asset_id");--> statement-breakpoint
CREATE INDEX "idx_assignment_version_attachment_sort" ON "assignment_version_attachment" USING btree ("assignment_version_id","sort_order","id");--> statement-breakpoint
CREATE INDEX "idx_assignment_version_attachment_asset" ON "assignment_version_attachment" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "idx_lesson_assignment_sort" ON "lesson_assignment" USING btree ("lesson_id","sort_order","assignment_id");--> statement-breakpoint
CREATE INDEX "idx_lesson_assignment_assignment" ON "lesson_assignment" USING btree ("assignment_id");--> statement-breakpoint
ALTER TABLE "assignment" ADD CONSTRAINT "assignment_course_id_course_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."course"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment" ADD CONSTRAINT "assignment_current_version_id_assignment_version_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."assignment_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment" ADD CONSTRAINT "assignment_published_version_id_assignment_version_id_fk" FOREIGN KEY ("published_version_id") REFERENCES "public"."assignment_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment" ADD CONSTRAINT "assignment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_assignment_version_id_assignment_version_id_fk" FOREIGN KEY ("assignment_version_id") REFERENCES "public"."assignment_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_review" ADD CONSTRAINT "submission_review_invalidated_by_user_id_fk" FOREIGN KEY ("invalidated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_assignment_course_created" ON "assignment" USING btree ("course_id","deleted_at","created_at","id");