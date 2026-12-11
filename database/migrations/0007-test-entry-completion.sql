ALTER TABLE sfa_portal_tests ADD COLUMN completed_at TEXT;

-- Existing lists required marks or an absent state for every enrolled student
-- before they could be saved, so they are already past the approval boundary.
UPDATE sfa_portal_tests
SET completed_at = COALESCE(updated_at, CURRENT_TIMESTAMP)
WHERE completed_at IS NULL;
