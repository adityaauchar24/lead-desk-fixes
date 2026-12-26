-- Bug 5: migration 003 added the `content` column but its backfill used
-- `WHERE content IS NOT NULL`, which matched zero rows (the column was
-- NULL for every existing note). Copy `body` into `content` for every
-- note that still has no content.
UPDATE notes
SET content = body
WHERE content IS NULL OR content = '';