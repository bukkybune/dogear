CREATE TYPE "public"."work_schedule" AS ENUM('full_time', 'part_time');--> statement-breakpoint
ALTER TYPE "public"."authorization_type" ADD VALUE 'pre_completion_opt';--> statement-breakpoint
ALTER TABLE "authorization_periods" ADD COLUMN "employer" text;--> statement-breakpoint
ALTER TABLE "authorization_periods" ADD COLUMN "work_schedule" "work_schedule";--> statement-breakpoint
ALTER TABLE "authorization_periods" ADD CONSTRAINT "authorization_periods_employer_only_cpt" CHECK ("authorization_periods"."employer" is null or "authorization_periods"."type"::text = 'cpt');--> statement-breakpoint
ALTER TABLE "authorization_periods" ADD CONSTRAINT "authorization_periods_employer_length" CHECK ("authorization_periods"."employer" is null or char_length("authorization_periods"."employer") between 1 and 200);--> statement-breakpoint
ALTER TABLE "authorization_periods" ADD CONSTRAINT "authorization_periods_schedule_only_scheduled" CHECK ("authorization_periods"."work_schedule" is null or "authorization_periods"."type"::text in ('cpt', 'pre_completion_opt'));