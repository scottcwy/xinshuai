CREATE TABLE "system_alert" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"severity" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"message" text NOT NULL,
	"detected_at" timestamp DEFAULT now() NOT NULL,
	"resolved_by" text,
	"resolved_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "system_alert" ADD CONSTRAINT "system_alert_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_system_alert_status_detected" ON "system_alert" USING btree ("status","detected_at");--> statement-breakpoint
CREATE INDEX "idx_system_alert_type_detected" ON "system_alert" USING btree ("type","detected_at");