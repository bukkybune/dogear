-- The current status is now the most recently RECORDED status entry
-- (created_at, then occurred_at, then id), not the latest-dated one.
-- Recompute it for every application so existing rows follow the new rule.
-- Only rows whose value changes are written. updated_at is left alone: this
-- corrects derived data, it is not a user edit.
UPDATE "applications" AS a
SET "current_status" = latest."status"
FROM (
  SELECT DISTINCT ON ("application_id") "application_id", "status"
  FROM "status_events"
  ORDER BY "application_id", "created_at" DESC, "occurred_at" DESC, "id" DESC
) AS latest
WHERE latest."application_id" = a."id"
  AND a."current_status" IS DISTINCT FROM latest."status";
