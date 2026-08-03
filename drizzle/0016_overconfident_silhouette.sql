CREATE TABLE "media_upload_session" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"kind" text NOT NULL,
	"asset_id" text,
	"bucket_class" text NOT NULL,
	"source_key" text NOT NULL,
	"original_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"declared_size_bytes" bigint,
	"status" text NOT NULL,
	"upload_id" text,
	"scope_type" text NOT NULL,
	"scope_id" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"confirmed_at" timestamp,
	"error_code" text,
	"error_message" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assignment_version_attachment" DROP CONSTRAINT "ck_assignment_version_attachment_type";--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "content_doc" jsonb;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "document_schema_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "media_upload_session" ADD CONSTRAINT "media_upload_session_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_upload_session" ADD CONSTRAINT "media_upload_session_asset_id_media_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_media_upload_session_actor_status_created" ON "media_upload_session" USING btree ("actor_id","status","created_at","id");--> statement-breakpoint
CREATE INDEX "idx_media_upload_session_asset" ON "media_upload_session" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "idx_media_upload_session_scope" ON "media_upload_session" USING btree ("scope_type","scope_id");--> statement-breakpoint
CREATE INDEX "idx_media_upload_session_expiry" ON "media_upload_session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_submission_attachment_asset" ON "submission_attachment" USING btree ("asset_id");--> statement-breakpoint
ALTER TABLE "assignment_version_attachment" ADD CONSTRAINT "ck_assignment_version_attachment_type" CHECK ("assignment_version_attachment"."type" IN ('image', 'video', 'attachment'));