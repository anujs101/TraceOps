-- Contracts v1.8 (persistence.md §1; docs/proposals/contracts-v1.8.md, item 2)

-- A follow-up investigation runs when an incident episode resolves
-- (job key incident:<id>:followup:<reopen_count>, detection.md §4).
ALTER TABLE investigations DROP CONSTRAINT investigations_trigger_check;
ALTER TABLE investigations ADD CONSTRAINT investigations_trigger_check CHECK ("trigger" IN ('auto','manual','followup'));

-- For a follow-up: the newest completed investigation of the same episode at claim time.
-- NULL when there is none, and for every other trigger. Only a follow-up may set it.
ALTER TABLE investigations ADD COLUMN follows_investigation_id uuid NULL REFERENCES investigations(id);
ALTER TABLE investigations ADD CONSTRAINT investigations_follows_only_followup
  CHECK (follows_investigation_id IS NULL OR "trigger" = 'followup');
