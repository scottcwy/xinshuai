CREATE TABLE "media_upload_request" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"endpoint_scope" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"response_status" integer,
	"response_json" text,
	"lease_expires_at" timestamp,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storage_capacity_snapshot" (
	"id" text PRIMARY KEY NOT NULL,
	"public_assets_bytes" bigint NOT NULL,
	"course_media_bytes" bigint NOT NULL,
	"attachments_bytes" bigint NOT NULL,
	"backups_bytes" bigint NOT NULL,
	"total_bytes" bigint NOT NULL,
	"collected_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "worker_heartbeat" (
	"worker_name" text PRIMARY KEY NOT NULL,
	"worker_id" text NOT NULL,
	"last_seen_at" timestamp NOT NULL,
	"metadata_json" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "original_name" text;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "mime_type" text;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "owner_user_id" text;--> statement-breakpoint
ALTER TABLE "media_asset" ADD COLUMN "pending_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "media_upload_request" ADD CONSTRAINT "media_upload_request_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_media_upload_request_actor_endpoint_key" ON "media_upload_request" USING btree ("actor_id","endpoint_scope","idempotency_key");--> statement-breakpoint
CREATE INDEX "idx_media_upload_request_lease" ON "media_upload_request" USING btree ("status","lease_expires_at","created_at","id");--> statement-breakpoint
CREATE INDEX "idx_media_upload_request_expiry" ON "media_upload_request" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_storage_capacity_collected" ON "storage_capacity_snapshot" USING btree ("collected_at","id");--> statement-breakpoint
CREATE INDEX "idx_worker_heartbeat_last_seen" ON "worker_heartbeat" USING btree ("last_seen_at");--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;