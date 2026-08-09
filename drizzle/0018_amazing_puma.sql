CREATE TABLE "rate_limit_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_rate_limit_event_key_created" ON "rate_limit_event" USING btree ("key","created_at");