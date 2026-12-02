-- Dhwani OS: constraints Drizzle cannot express.

CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint

-- No two live (pending/confirmed) bookings may overlap in the same room.
-- Enforced by PostgreSQL itself, so concurrent requests cannot both succeed.
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_no_overlap"
  EXCLUDE USING gist (
    "room_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("status" IN ('pending', 'confirmed'));
--> statement-breakpoint

-- Audit trails are append-only.
CREATE OR REPLACE FUNCTION dhwani_forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint

CREATE TRIGGER booking_events_append_only
  BEFORE UPDATE OR DELETE ON "booking_events"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint

-- Bookings and moderation actions are never hard-deleted (status / reversal instead).
CREATE TRIGGER bookings_no_delete
  BEFORE DELETE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint

CREATE TRIGGER moderation_actions_no_delete
  BEFORE DELETE ON "moderation_actions"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint

-- A band that has members must always keep at least one active leader
-- (checked at commit time so leadership can be transferred inside a transaction).
CREATE OR REPLACE FUNCTION dhwani_band_has_leader() RETURNS trigger AS $$
DECLARE
  b uuid := COALESCE(NEW.band_id, OLD.band_id);
  active_members int;
  leaders int;
  band_state band_status;
BEGIN
  SELECT status INTO band_state FROM bands WHERE id = b;
  IF band_state = 'archived' OR band_state = 'rejected' THEN
    RETURN NULL;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE role = 'leader')
    INTO active_members, leaders
    FROM band_members WHERE band_id = b AND left_at IS NULL;
  IF active_members > 0 AND leaders = 0 THEN
    RAISE EXCEPTION 'band % would be left without a leader', b USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint

CREATE CONSTRAINT TRIGGER band_members_keep_leader
  AFTER INSERT OR UPDATE OR DELETE ON "band_members"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION dhwani_band_has_leader();
