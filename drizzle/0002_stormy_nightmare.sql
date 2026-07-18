CREATE TABLE "course_access_grant" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"user_id" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text,
	"starts_at" timestamp NOT NULL,
	"expires_at" timestamp NOT NULL,
	"granted_by" text,
	"reason" text NOT NULL,
	"revoked_at" timestamp,
	"revoked_by" text,
	"revoke_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_access_grant" ADD CONSTRAINT "course_access_grant_course_id_course_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."course"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_access_grant" ADD CONSTRAINT "course_access_grant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_access_grant" ADD CONSTRAINT "course_access_grant_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_access_grant" ADD CONSTRAINT "course_access_grant_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_access_grant_active" ON "course_access_grant" USING btree ("course_id","user_id","expires_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_course_access_grant_source" ON "course_access_grant" USING btree ("source_type","source_id");