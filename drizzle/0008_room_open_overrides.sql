CREATE TABLE "room_open_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"kind" text DEFAULT 'holiday' NOT NULL,
	"title" text NOT NULL,
	"start_minute" integer DEFAULT 0 NOT NULL,
	"end_minute" integer DEFAULT 1440 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "open_override_dates" CHECK ("room_open_overrides"."end_date" >= "room_open_overrides"."start_date"),
	CONSTRAINT "open_override_minutes" CHECK ("room_open_overrides"."start_minute" >= 0 AND "room_open_overrides"."end_minute" <= 1440 AND "room_open_overrides"."start_minute" < "room_open_overrides"."end_minute")
);
--> statement-breakpoint
ALTER TABLE "room_open_overrides" ADD CONSTRAINT "room_open_overrides_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_open_overrides" ADD CONSTRAINT "room_open_overrides_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_open_overrides_room_dates_idx" ON "room_open_overrides" USING btree ("room_id","start_date","end_date");
--> statement-breakpoint
INSERT INTO "room_open_overrides" ("room_id", "start_date", "end_date", "kind", "title", "start_minute", "end_minute")
SELECT r."id", v.start_date, v.end_date, v.kind, v.title, v.start_minute, v.end_minute
FROM "rooms" r
CROSS JOIN (
	VALUES
		('2026-12-01'::date, '2026-12-31'::date, 'vacation', 'Winter Vacation (December)', 0, 1440),
		('2027-01-01'::date, '2027-01-01'::date, 'holiday', 'New Year''s Day', 0, 1440),
		('2027-01-02'::date, '2027-01-04'::date, 'vacation', 'Winter Break (Pre-Semester)', 0, 1440),
		('2027-01-14'::date, '2027-01-15'::date, 'holiday', 'Makar Sankranti / Sohrai', 0, 1440),
		('2027-01-26'::date, '2027-01-26'::date, 'holiday', 'Republic Day', 0, 1440),
		('2027-01-30'::date, '2027-02-01'::date, 'event', 'Annual Athletic Meet', 0, 1440),
		('2027-02-11'::date, '2027-02-11'::date, 'holiday', 'Basant Panchami', 0, 1440),
		('2027-03-06'::date, '2027-03-06'::date, 'holiday', 'Maha Shivaratri', 0, 1440),
		('2027-03-10'::date, '2027-03-10'::date, 'holiday', 'Eid-ul-Fitr', 0, 1440),
		('2027-03-22'::date, '2027-03-24'::date, 'holiday', 'Holi', 0, 1440),
		('2027-03-26'::date, '2027-03-28'::date, 'event', 'BITOTSAV 2027 & Good Friday', 0, 1440),
		('2027-04-14'::date, '2027-04-14'::date, 'holiday', 'Dr. B. R. Ambedkar Jayanti', 0, 1440),
		('2027-04-15'::date, '2027-04-15'::date, 'holiday', 'Ram Navami', 0, 1440),
		('2027-04-19'::date, '2027-04-19'::date, 'holiday', 'Mahavir Jayanti', 0, 1440),
		('2027-05-07'::date, '2027-08-06'::date, 'vacation', 'Summer Vacation (3 Months)', 0, 1440),
		('2027-08-15'::date, '2027-08-15'::date, 'holiday', 'Independence Day', 0, 1440),
		('2027-08-17'::date, '2027-08-17'::date, 'holiday', 'Raksha Bandhan', 0, 1440),
		('2027-08-25'::date, '2027-08-25'::date, 'holiday', 'Janmashtami', 0, 1440),
		('2027-09-17'::date, '2027-09-17'::date, 'holiday', 'Vishwakarma Puja', 0, 1440),
		('2027-10-02'::date, '2027-10-02'::date, 'holiday', 'Gandhi Jayanti', 0, 1440),
		('2027-10-05'::date, '2027-10-10'::date, 'holiday', 'Durga Puja & Dussehra', 0, 1440),
		('2027-10-28'::date, '2027-10-30'::date, 'holiday', 'Deepawali & Govardhan Puja', 0, 1440),
		('2027-11-04'::date, '2027-11-05'::date, 'holiday', 'Chhath Puja', 0, 1440),
		('2027-11-14'::date, '2027-11-15'::date, 'holiday', 'Guru Nanak Jayanti & Birsa Jayanti', 0, 1440),
		('2027-12-01'::date, '2027-12-31'::date, 'vacation', 'Winter Vacation (December)', 0, 1440)
) AS v(start_date, end_date, kind, title, start_minute, end_minute)
WHERE r."is_active" = true
  AND NOT EXISTS (
    SELECT 1 FROM "room_open_overrides" o
    WHERE o."room_id" = r."id"
      AND o."start_date" = v.start_date
      AND o."end_date" = v.end_date
      AND o."title" = v.title
  );