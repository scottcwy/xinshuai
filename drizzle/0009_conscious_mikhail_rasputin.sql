ALTER TABLE "media_upload_request" ALTER COLUMN "request_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "media_upload_request" ADD COLUMN "preflight_hash" text;