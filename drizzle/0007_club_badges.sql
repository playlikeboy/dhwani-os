CREATE TABLE "club_badges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"icon" text DEFAULT 'award' NOT NULL,
	"tone" text DEFAULT 'lime' NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_badges_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "member_badges" (
	"user_id" text NOT NULL,
	"badge_id" uuid NOT NULL,
	"assigned_by" text,
	"note" text,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_badges_user_id_badge_id_pk" PRIMARY KEY("user_id","badge_id")
);
--> statement-breakpoint
ALTER TABLE "club_badges" ADD CONSTRAINT "club_badges_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_badges" ADD CONSTRAINT "member_badges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_badges" ADD CONSTRAINT "member_badges_badge_id_club_badges_id_fk" FOREIGN KEY ("badge_id") REFERENCES "public"."club_badges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_badges" ADD CONSTRAINT "member_badges_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "club_badges_name_ci_idx" ON "club_badges" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "member_badges_badge_idx" ON "member_badges" USING btree ("badge_id");--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES ('badges.manage', 'Create club badges and assign office-bearer titles')
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "role_permissions" ("role", "permission_key")
VALUES ('super_admin', 'badges.manage'), ('admin', 'badges.manage')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "club_badges" ("name", "slug", "description", "icon", "tone", "sort_order")
VALUES
  ('President', 'president', 'Club President', 'crown', 'coral', 10),
  ('Vice President', 'vice-president', 'Club Vice President', 'crown', 'amber', 20),
  ('General Secretary', 'general-secretary', 'Club General Secretary', 'shield', 'lime', 30),
  ('Joint Secretary', 'joint-secretary', 'Club Joint Secretary', 'shield', 'sage', 40),
  ('Treasurer', 'treasurer', 'Club Treasurer', 'award', 'amber', 50),
  ('Technical & Sound Lead', 'tech-sound-lead', 'Audio, PA & room gear lead', 'wrench', 'neutral', 60),
  ('Events & Stage Head', 'events-stage-head', 'Live shows, NAAD & stage head', 'sparkles', 'coral', 70),
  ('Core Coordinator', 'core-coordinator', 'Core society coordinator', 'star', 'sage', 80),
  ('Mentor', 'mentor', 'Senior mentor & guide', 'music', 'neutral', 90)
ON CONFLICT ("slug") DO NOTHING;