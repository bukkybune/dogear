CREATE TYPE "public"."outreach_status" AS ENUM('to_contact', 'messaged', 'replied', 'no_reply');--> statement-breakpoint
CREATE TYPE "public"."touch_kind" AS ENUM('connection_request', 'message', 'email', 'call');--> statement-breakpoint
CREATE TABLE "outreach_links" (
	"application_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_links_pkey" PRIMARY KEY("application_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "outreach_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "outreach_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"role" text,
	"profile_url" text,
	"note" text,
	"status" "outreach_status" DEFAULT 'to_contact' NOT NULL,
	"follow_up_on" date,
	"follow_up_suggested" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_people_name_length" CHECK (char_length("outreach_people"."name") between 1 and 120),
	CONSTRAINT "outreach_people_role_length" CHECK ("outreach_people"."role" is null or char_length("outreach_people"."role") <= 120),
	CONSTRAINT "outreach_people_note_length" CHECK ("outreach_people"."note" is null or char_length("outreach_people"."note") <= 500),
	CONSTRAINT "outreach_people_profile_url_https" CHECK ("outreach_people"."profile_url" is null or ("outreach_people"."profile_url" like 'https://%' and char_length("outreach_people"."profile_url") <= 2048)),
	CONSTRAINT "outreach_people_suggested_needs_date" CHECK ("outreach_people"."follow_up_on" is not null or not "outreach_people"."follow_up_suggested")
);
--> statement-breakpoint
ALTER TABLE "outreach_people" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "outreach_touches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"kind" "touch_kind" NOT NULL,
	"occurred_on" date NOT NULL,
	"replied" boolean DEFAULT false NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_touches_note_length" CHECK ("outreach_touches"."note" is null or char_length("outreach_touches"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "outreach_touches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outreach_links" ADD CONSTRAINT "outreach_links_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_links" ADD CONSTRAINT "outreach_links_person_id_outreach_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."outreach_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_people" ADD CONSTRAINT "outreach_people_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_touches" ADD CONSTRAINT "outreach_touches_person_id_outreach_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."outreach_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outreach_links_person_idx" ON "outreach_links" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "outreach_people_user_follow_up_idx" ON "outreach_people" USING btree ("user_id","follow_up_on");--> statement-breakpoint
CREATE INDEX "outreach_touches_person_occurred_idx" ON "outreach_touches" USING btree ("person_id","occurred_on");