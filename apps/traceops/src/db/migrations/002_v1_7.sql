-- Contracts v1.7 (persistence.md §1; docs/proposals/contracts-v1.7.md)

-- Item 1: first_started_at is set on first open and never changed; started_at/detected_at
-- now describe the current episode (detection.md §4). Existing rows: first episode = started_at.
ALTER TABLE incidents ADD COLUMN first_started_at timestamptz NULL;
UPDATE incidents SET first_started_at = started_at WHERE first_started_at IS NULL;
ALTER TABLE incidents ALTER COLUMN first_started_at SET NOT NULL;
ALTER TABLE incidents ADD CONSTRAINT incidents_first_started_before_episode CHECK (first_started_at <= started_at);

-- Item 3: validator result of every report round, in round order:
-- [{ round: 0|1, validation, violations, warnings }]. Never an earlier attempt's report text.
ALTER TABLE reports ADD COLUMN attempts jsonb NOT NULL DEFAULT '[]';
