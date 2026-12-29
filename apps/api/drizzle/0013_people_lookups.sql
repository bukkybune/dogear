CREATE TABLE "people_lookups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "people_lookups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "people_lookups" ADD CONSTRAINT "people_lookups_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "people_lookups_user_created_idx" ON "people_lookups" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "people_lookups_created_idx" ON "people_lookups" USING btree ("created_at");