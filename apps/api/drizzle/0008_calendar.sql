CREATE TYPE "public"."calendar_builtin" AS ENUM('interviews', 'follow_ups', 'authorization');--> statement-breakpoint
CREATE TYPE "public"."calendar_color" AS ENUM('clay', 'straw', 'sage', 'blue', 'lilac', 'peach', 'rose', 'stone');--> statement-breakpoint
CREATE TABLE "calendar_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"builtin" "calendar_builtin",
	"name" text,
	"color" "calendar_color" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_categories_named_or_builtin" CHECK (("calendar_categories"."builtin" is null and "calendar_categories"."name" is not null) or ("calendar_categories"."builtin" is not null and "calendar_categories"."name" is null)),
	CONSTRAINT "calendar_categories_name_length" CHECK ("calendar_categories"."name" is null or char_length("calendar_categories"."name") between 1 and 40)
);
--> statement-breakpoint
ALTER TABLE "calendar_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid,
	"title" text NOT NULL,
	"date" date NOT NULL,
	"time" time,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_events_title_length" CHECK (char_length("calendar_events"."title") between 1 and 200),
	CONSTRAINT "calendar_events_note_length" CHECK ("calendar_events"."note" is null or char_length("calendar_events"."note") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "calendar_categories" ADD CONSTRAINT "calendar_categories_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_category_id_calendar_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."calendar_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_categories_user_builtin_idx" ON "calendar_categories" USING btree ("user_id","builtin");--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_categories_user_name_idx" ON "calendar_categories" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "calendar_events_user_date_idx" ON "calendar_events" USING btree ("user_id","date");