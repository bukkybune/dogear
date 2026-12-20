CREATE TYPE "public"."authorization_situation" AS ENUM('student', 'graduated_not_applied', 'applied_waiting', 'have_ead', 'on_stem', 'not_sure');--> statement-breakpoint
CREATE TABLE "authorization_setup" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"situation" "authorization_situation",
	"program_end_date" date,
	"requested_start_date" date,
	"skipped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "authorization_setup_answered_or_skipped" CHECK ("authorization_setup"."situation" is not null or "authorization_setup"."skipped_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "authorization_setup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "authorization_setup" ADD CONSTRAINT "authorization_setup_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;