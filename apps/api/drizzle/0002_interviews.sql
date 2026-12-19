CREATE TYPE "public"."interview_type" AS ENUM('phone_screen', 'technical', 'behavioral', 'onsite', 'final', 'other');--> statement-breakpoint
CREATE TABLE "interviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"type" "interview_type" DEFAULT 'other' NOT NULL,
	"duration_minutes" integer,
	"link_or_location" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interviews_duration_minutes_range" CHECK ("interviews"."duration_minutes" is null or "interviews"."duration_minutes" between 5 and 600)
);
--> statement-breakpoint
ALTER TABLE "interviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interviews_application_scheduled_idx" ON "interviews" USING btree ("application_id","scheduled_at");