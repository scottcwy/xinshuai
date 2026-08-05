-- Rollback for 0016: media_upload_session 会话表与 submission 文档字段。
ALTER TABLE "assignment_version_attachment" DROP CONSTRAINT "ck_assignment_version_attachment_type";--> statement-breakpoint
ALTER TABLE "submission" DROP COLUMN "document_schema_version";--> statement-breakpoint
ALTER TABLE "submission" DROP COLUMN "content_doc";--> statement-breakpoint
DROP INDEX "idx_media_upload_session_actor_status_created";--> statement-breakpoint
DROP INDEX "idx_media_upload_session_asset";--> statement-breakpoint
DROP INDEX "idx_media_upload_session_scope";--> statement-breakpoint
DROP INDEX "idx_media_upload_session_expiry";--> statement-breakpoint
DROP INDEX "idx_submission_attachment_asset";--> statement-breakpoint
ALTER TABLE "media_upload_session" DROP CONSTRAINT "media_upload_session_actor_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "media_upload_session" DROP CONSTRAINT "media_upload_session_asset_id_media_asset_id_fk";--> statement-breakpoint
DROP TABLE "media_upload_session";--> statement-breakpoint
ALTER TABLE "assignment_version_attachment" ADD CONSTRAINT "ck_assignment_version_attachment_type" CHECK ("assignment_version_attachment"."type" IN ('image', 'video'));
