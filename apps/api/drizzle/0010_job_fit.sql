CREATE TYPE "public"."fit_answer" AS ENUM('yes', 'no', 'unknown');--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "closes_on" date;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "opt_fit" "fit_answer" DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "sponsorship" "fit_answer" DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "work_auth_note" text;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_work_auth_note_length" CHECK ("applications"."work_auth_note" is null or char_length("applications"."work_auth_note") <= 500);