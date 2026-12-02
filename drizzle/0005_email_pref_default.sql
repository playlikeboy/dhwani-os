ALTER TABLE "notification_preferences" ALTER COLUMN "email" SET DEFAULT true;--> statement-breakpoint
UPDATE "notification_preferences" SET "email" = true;
