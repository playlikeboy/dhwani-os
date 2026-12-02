ALTER TABLE "user_profiles" ADD COLUMN "roll_no" text;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD COLUMN "entry_year" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "user_profiles_roll_no_unique" ON "user_profiles" USING btree (upper("roll_no")) WHERE "user_profiles"."roll_no" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_profiles_entry_year_idx" ON "user_profiles" USING btree ("entry_year");--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "entry_year_range" CHECK ("user_profiles"."entry_year" IS NULL OR "user_profiles"."entry_year" BETWEEN 1990 AND 2100);