CREATE TABLE "brand" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"logo_image_asset_id" text,
	"website_url" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "inquiry" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"service" text NOT NULL,
	"budget" text DEFAULT '' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"dedupe_key" text NOT NULL,
	"ip_hash" text NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp,
	"notification_status" text DEFAULT 'pending' NOT NULL,
	"notification_error_code" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp,
	"purge_after" timestamp
);
--> statement-breakpoint
CREATE TABLE "inquiry_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"ip_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portfolio_case" (
	"id" text PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"classification" text NOT NULL,
	"title" text NOT NULL,
	"client" text NOT NULL,
	"completed_month" text NOT NULL,
	"lead" text NOT NULL,
	"cover_image_asset_id" text,
	"video_asset_id" text,
	"overview" text NOT NULL,
	"sections_json" text DEFAULT '[]' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "social_account" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"logo_image_asset_id" text,
	"url" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "team_member" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"location" text NOT NULL,
	"experience" text NOT NULL,
	"education" text NOT NULL,
	"honors" text NOT NULL,
	"bio" text NOT NULL,
	"experience_items_json" text DEFAULT '[]' NOT NULL,
	"portrait_image_asset_id" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "team_member_portfolio_case" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"case_id" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "brand" ADD CONSTRAINT "brand_logo_image_asset_id_media_asset_id_fk" FOREIGN KEY ("logo_image_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_case" ADD CONSTRAINT "portfolio_case_cover_image_asset_id_media_asset_id_fk" FOREIGN KEY ("cover_image_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_case" ADD CONSTRAINT "portfolio_case_video_asset_id_media_asset_id_fk" FOREIGN KEY ("video_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_account" ADD CONSTRAINT "social_account_logo_image_asset_id_media_asset_id_fk" FOREIGN KEY ("logo_image_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member" ADD CONSTRAINT "team_member_portrait_image_asset_id_media_asset_id_fk" FOREIGN KEY ("portrait_image_asset_id") REFERENCES "public"."media_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_portfolio_case" ADD CONSTRAINT "team_member_portfolio_case_member_id_team_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."team_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_member_portfolio_case" ADD CONSTRAINT "team_member_portfolio_case_case_id_portfolio_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."portfolio_case"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_brand_active_sort" ON "brand" USING btree ("is_active","sort_order","id");--> statement-breakpoint
CREATE INDEX "idx_brand_deleted" ON "brand" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "idx_inquiry_created" ON "inquiry" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "idx_inquiry_filter" ON "inquiry" USING btree ("is_read","service","deleted_at","created_at");--> statement-breakpoint
CREATE INDEX "idx_inquiry_dedupe_created" ON "inquiry" USING btree ("dedupe_key","created_at");--> statement-breakpoint
CREATE INDEX "idx_inquiry_attempt_ip_created" ON "inquiry_attempt" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "idx_inquiry_attempt_created" ON "inquiry_attempt" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_portfolio_case_active_sort" ON "portfolio_case" USING btree ("is_active","sort_order","id");--> statement-breakpoint
CREATE INDEX "idx_portfolio_case_deleted" ON "portfolio_case" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "idx_social_account_active_sort" ON "social_account" USING btree ("is_active","sort_order","id");--> statement-breakpoint
CREATE INDEX "idx_social_account_deleted" ON "social_account" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "idx_team_member_active_sort" ON "team_member" USING btree ("is_active","sort_order","id");--> statement-breakpoint
CREATE INDEX "idx_team_member_deleted" ON "team_member" USING btree ("deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_team_member_portfolio_case_member_case" ON "team_member_portfolio_case" USING btree ("member_id","case_id");--> statement-breakpoint
CREATE INDEX "idx_team_member_portfolio_case_member_sort" ON "team_member_portfolio_case" USING btree ("member_id","sort_order","case_id");