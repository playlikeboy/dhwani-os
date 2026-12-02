-- Key history, repair timelines and status history are permanent records.
CREATE TRIGGER key_movements_append_only
  BEFORE UPDATE OR DELETE ON "key_movements"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER key_disputes_no_delete
  BEFORE DELETE ON "key_disputes"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER key_confirmations_no_delete
  BEFORE DELETE ON "key_handover_confirmations"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER equipment_repair_updates_append_only
  BEFORE UPDATE OR DELETE ON "equipment_repair_updates"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER equipment_status_history_append_only
  BEFORE UPDATE OR DELETE ON "equipment_status_history"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER equipment_reports_no_delete
  BEFORE DELETE ON "equipment_reports"
  FOR EACH ROW EXECUTE FUNCTION dhwani_forbid_mutation();
--> statement-breakpoint
-- Default key set: the main music room key is the one shown in the app header.
INSERT INTO "club_keys" ("name", "slug", "description", "is_primary")
VALUES ('Music room main key', 'music-room', 'Main door key of the Dhwani music room', true)
ON CONFLICT ("slug") DO NOTHING;
