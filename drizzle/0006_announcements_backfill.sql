-- Announcements created before delivery tracking existed must not be re-sent by the fan-out job.
UPDATE "announcements" SET "delivered_at" = "created_at", "starts_at" = LEAST("starts_at", "created_at") WHERE "delivered_at" IS NULL AND "created_at" < now();
