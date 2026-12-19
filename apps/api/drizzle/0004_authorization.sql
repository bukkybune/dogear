CREATE TYPE "public"."authorization_type" AS ENUM('opt', 'stem_opt', 'cpt', 'other');--> statement-breakpoint
CREATE TABLE "authorization_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" "authorization_type" NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "authorization_periods_dates_ordered" CHECK ("authorization_periods"."end_date" is null or "authorization_periods"."end_date" >= "authorization_periods"."start_date"),
	CONSTRAINT "authorization_periods_note_length" CHECK ("authorization_periods"."note" is null or char_length("authorization_periods"."note") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "authorization_periods" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "employment_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"authorization_period_id" uuid NOT NULL,
	"employer" text NOT NULL,
	"job_title" text,
	"start_date" date NOT NULL,
	"end_date" date,
	"hours_per_week" integer NOT NULL,
	"paid" boolean NOT NULL,
	"related_to_field" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employment_records_dates_ordered" CHECK ("employment_records"."end_date" is null or "employment_records"."end_date" >= "employment_records"."start_date"),
	CONSTRAINT "employment_records_hours_range" CHECK ("employment_records"."hours_per_week" between 1 and 168),
	CONSTRAINT "employment_records_employer_length" CHECK (char_length("employment_records"."employer") between 1 and 200),
	CONSTRAINT "employment_records_job_title_length" CHECK ("employment_records"."job_title" is null or char_length("employment_records"."job_title") <= 200)
);
--> statement-breakpoint
ALTER TABLE "employment_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "authorization_periods" ADD CONSTRAINT "authorization_periods_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employment_records" ADD CONSTRAINT "employment_records_period_fk" FOREIGN KEY ("authorization_period_id") REFERENCES "public"."authorization_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "authorization_periods_user_start_idx" ON "authorization_periods" USING btree ("user_id","start_date");--> statement-breakpoint
CREATE INDEX "employment_records_period_start_idx" ON "employment_records" USING btree ("authorization_period_id","start_date");