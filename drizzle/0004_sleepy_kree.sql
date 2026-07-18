CREATE TABLE "course_order" (
	"id" text PRIMARY KEY NOT NULL,
	"order_no" text NOT NULL,
	"user_id" text NOT NULL,
	"course_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text NOT NULL,
	"payment_method" text NOT NULL,
	"external_trade_no" text,
	"access_days" integer NOT NULL,
	"created_by" text NOT NULL,
	"confirmed_by" text,
	"paid_at" timestamp,
	"cancelled_at" timestamp,
	"refunded_by" text,
	"refunded_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "course_order_order_no_unique" UNIQUE("order_no")
);
--> statement-breakpoint
ALTER TABLE "course_order" ADD CONSTRAINT "course_order_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_order" ADD CONSTRAINT "course_order_course_id_course_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."course"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_order" ADD CONSTRAINT "course_order_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_order" ADD CONSTRAINT "course_order_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_order" ADD CONSTRAINT "course_order_refunded_by_user_id_fk" FOREIGN KEY ("refunded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_course_order_status_created" ON "course_order" USING btree ("status","created_at","id");--> statement-breakpoint
CREATE INDEX "idx_course_order_user_course" ON "course_order" USING btree ("user_id","course_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_course_order_external_trade" ON "course_order" USING btree ("external_trade_no");